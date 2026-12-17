import { Platform, Share } from 'react-native';
import { File, Paths } from 'expo-file-system';

/** What `saveCsv` did. */
export type Saved = 'saved' | 'shared' | 'cancelled';

/**
 * Hands a spreadsheet (CSV text the API made) to the person: the web app
 * saves it as a download; the iPhone app writes the file and opens the
 * share sheet (Save to Files, Mail, Drive…); the Android app shares the text
 * (its share sheet takes only text without a new native module).
 */
export async function saveCsv(name: string, csv: string): Promise<Saved> {
  if (Platform.OS === 'web') {
    const doc = (globalThis as { document?: { createElement: (t: string) => { href: string; download: string; click: () => void } } }).document;
    const href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = doc!.createElement('a');
    a.href = href;
    a.download = name;
    a.click();
    URL.revokeObjectURL(href);
    return 'saved';
  }
  if (Platform.OS === 'ios') {
    const file = new File(Paths.cache, name);
    file.create({ overwrite: true });
    file.write(csv);
    const r = await Share.share({ url: file.uri });
    return r.action === Share.dismissedAction ? 'cancelled' : 'shared';
  }
  const r = await Share.share({ title: name, message: csv });
  return r.action === Share.dismissedAction ? 'cancelled' : 'shared';
}
