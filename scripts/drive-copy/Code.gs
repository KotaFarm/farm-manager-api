/**
 * Kovana app → Google Drive photo copy (Gagan, Dec 2026).
 *
 * A tiny Google Apps Script web app that runs as the farm's Google account
 * and saves farm photos into the AppSheet photo folders (Daily Work_Images,
 * Harvest_Images, Progress_Images, Plantings_Images), next to the AppSheet
 * photos. Two callers:
 *   - phones send each photo's full-size original with a one-file ticket
 *     from the API (POST /v1/uploads/drive-original), signed with SECRET, so
 *     the secret itself never reaches a phone;
 *   - the nightly "Backup" workflow (scripts/copy-photos-to-drive.ts) sends
 *     the app-size copy of any photo still missing, with SECRET, and once a
 *     month the encrypted database dump into Database_Backups
 *     (scripts/db-to-drive.ts), kept for good.
 * A Google service account can't do this: it has no Drive storage of its
 * own, so it can't own files in a Gmail Drive.
 *
 * Setup (once): script.google.com → New project → paste this file →
 *   Project settings → Script properties: SECRET (a long random string, the
 *   same as DRIVE_COPY_SECRET on GitHub and on the API in Vercel) and
 *   ROOT_FOLDER_ID (the AppSheet folder holding the *_Images folders) →
 *   Deploy → New deployment → Web app, Execute as: Me, Who has access:
 *   Anyone → copy the URL into DRIVE_COPY_URL (GitHub secret and Vercel).
 *   "Anyone" only means the URL answers without a Google sign-in: every
 *   call must carry SECRET or a valid ticket, and the script can only add
 *   files to those four folders and list the names it added.
 * After changing this file: Deploy → Manage deployments → edit → New version.
 */
var FOLDERS = ['Daily Work_Images', 'Harvest_Images', 'Progress_Images', 'Plantings_Images'];
// Photos, and since Dec 2026 short videos and voice notes (the same extensions as `isVideoPath` in
// src/common/utils/videos.ts). Before that only images matched, so every video was refused with "bad name".
var NAME = /^Kovana app [\w .-]+\.(jpg|jpeg|png|webp|heic|mp4|mov|m4v|webm|3gp|m4a|aac|weba|ogg)$/;
var MAX_BYTES = 25 * 1024 * 1024;
// Monthly encrypted database copy (scripts/db-to-drive.ts, nightly "Backup" workflow). Only with
// SECRET, never a phone's ticket; files are only added, never replaced or deleted.
var BACKUP_FOLDER = 'Database_Backups';
var BACKUP_NAME = /^Kovana db \d{4}-\d{2}-\d{2}\.dump\.gpg$/;

function doPost(e) {
  var props = PropertiesService.getScriptProperties();
  var secret = props.getProperty('SECRET');
  var body = JSON.parse(e.postData.contents);
  var bySecret = !!body.secret && body.secret === secret;
  if (!bySecret && !validTicket_(body, secret)) return json_({ ok: false, error: 'forbidden' });
  var backup = body.folder === BACKUP_FOLDER;
  if (backup && !bySecret) return json_({ ok: false, error: 'forbidden' });
  if (!backup && FOLDERS.indexOf(body.folder) < 0) return json_({ ok: false, error: 'unknown folder' });
  var root = DriveApp.getFolderById(props.getProperty('ROOT_FOLDER_ID'));
  var found = root.getFoldersByName(body.folder);
  var folder = found.hasNext() ? found.next() : root.createFolder(body.folder);

  if (body.action === 'list') {
    if (!bySecret) return json_({ ok: false, error: 'forbidden' });
    var names = [];
    var files = folder.searchFiles('title contains "' + (backup ? 'Kovana db' : 'Kovana app') + '" and trashed = false');
    while (files.hasNext()) names.push(files.next().getName());
    return json_({ ok: true, names: names });
  }
  if (!(backup ? BACKUP_NAME : NAME).test(body.name || '')) return json_({ ok: false, error: 'bad name' });
  if (folder.getFilesByName(body.name).hasNext()) return json_({ ok: true, existed: true });
  var bytes = Utilities.base64Decode(body.data);
  if (bytes.length > MAX_BYTES) return json_({ ok: false, error: 'too big' });
  folder.createFile(Utilities.newBlob(bytes, body.type || 'image/jpeg', body.name));
  return json_({ ok: true });
}

/** A phone's ticket: HMAC-SHA256(SECRET, folder\nname\nexpires) in hex, not expired. */
function validTicket_(body, secret) {
  if (!secret || !body.signature || !body.expires || body.expires < Date.now() / 1000) return false;
  var raw = Utilities.computeHmacSha256Signature(body.folder + '\n' + body.name + '\n' + body.expires, secret);
  var hex = raw.map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
  return hex === body.signature;
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
