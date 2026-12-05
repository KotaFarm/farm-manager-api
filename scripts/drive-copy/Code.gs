/**
 * Kovana app → Google Drive photo copy (Gagan, Dec 2026).
 *
 * A tiny Google Apps Script web app that runs as the farm's Google account
 * and saves photos taken in the app into the AppSheet photo folders
 * (Daily Work_Images, Harvest_Images, Progress_Images, Plantings_Images),
 * next to the AppSheet photos. The nightly "Backup" workflow calls it
 * (scripts/copy-photos-to-drive.ts). A Google service account can't do this:
 * it has no Drive storage of its own, so it can't own files in a Gmail Drive.
 *
 * Setup (once): script.google.com → New project → paste this file →
 *   Project settings → Script properties: SECRET (a long random string, the
 *   same as the GitHub secret DRIVE_COPY_SECRET) and ROOT_FOLDER_ID (the
 *   AppSheet folder holding the *_Images folders) → Deploy → New deployment
 *   → Web app, Execute as: Me, Who has access: Anyone → copy the URL into the
 *   GitHub secret DRIVE_COPY_URL. "Anyone" only means the URL answers
 *   without a Google sign-in: every call must carry SECRET, and the script
 *   can only add files to that one folder's subfolders and list their names.
 */
function doPost(e) {
  var props = PropertiesService.getScriptProperties();
  var body = JSON.parse(e.postData.contents);
  if (!body.secret || body.secret !== props.getProperty('SECRET')) return json_({ ok: false, error: 'forbidden' });
  var folders = ['Daily Work_Images', 'Harvest_Images', 'Progress_Images', 'Plantings_Images'];
  if (folders.indexOf(body.folder) < 0) return json_({ ok: false, error: 'unknown folder' });
  var root = DriveApp.getFolderById(props.getProperty('ROOT_FOLDER_ID'));
  var found = root.getFoldersByName(body.folder);
  var folder = found.hasNext() ? found.next() : root.createFolder(body.folder);

  if (body.action === 'list') {
    var names = [];
    var files = folder.searchFiles('title contains "Kovana app" and trashed = false');
    while (files.hasNext()) names.push(files.next().getName());
    return json_({ ok: true, names: names });
  }
  if (!/^Kovana app [\w .-]+\.(jpg|jpeg|png|webp|heic)$/.test(body.name || '')) return json_({ ok: false, error: 'bad name' });
  if (folder.getFilesByName(body.name).hasNext()) return json_({ ok: true, existed: true });
  folder.createFile(Utilities.newBlob(Utilities.base64Decode(body.data), body.type || 'image/jpeg', body.name));
  return json_({ ok: true });
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
