import AdmZip = require('adm-zip');
import { BackupArchiveService } from '@/modules/backups/backup-archive.service';

// A payload carried as base64 inside the manifest cannot outgrow a JavaScript
// string (about 512 MB), so a large one goes in a zip entry of its own.
describe('BackupArchiveService: large payloads', () => {
  const input = {
    password: 'correct horse battery',
    workspace: { id: 'workspace-1', name: 'ACME Studio' },
    collections: { categories: [{ id: 'category-1', name: 'Supplies' }] },
    files: [{ path: 'statements/one.txt', contents: Buffer.from('invented file') }],
  };

  it('stores a payload over the inline limit as a binary entry and opens it again', async () => {
    const service = new BackupArchiveService();
    service.inlinePayloadLimit = 16;

    const archive = await service.create(input);
    const entries = new AdmZip(archive).getEntries().map(entry => entry.entryName);
    const manifest = JSON.parse(new AdmZip(archive).readAsText('manifest.json'));
    const opened = await service.open(archive, input.password);

    expect(entries.sort()).toEqual(['manifest.json', 'payload.bin']);
    expect(manifest.formatVersion).toBe(2);
    expect(manifest.encryption.payload.ciphertext).toBeUndefined();
    expect(opened.collections).toEqual(input.collections);
    expect(opened.files.get('statements/one.txt')?.toString()).toBe('invented file');
  });

  it('keeps a small backup in the format earlier versions read', async () => {
    const archive = await new BackupArchiveService().create(input);

    expect(JSON.parse(new AdmZip(archive).readAsText('manifest.json')).formatVersion).toBe(1);
  });

  it('refuses a binary payload that was changed', async () => {
    const service = new BackupArchiveService();
    service.inlinePayloadLimit = 16;
    const zip = new AdmZip(await service.create(input));
    const payload = Buffer.from(zip.getEntry('payload.bin')!.getData());
    payload[0] ^= 1;
    zip.updateFile('payload.bin', payload);

    await expect(service.open(zip.toBuffer(), input.password)).rejects.toMatchObject({
      status: 400,
    });
  });
});
