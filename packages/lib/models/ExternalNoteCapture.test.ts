import ExternalNoteCapture, { CaptureRequest } from './ExternalNoteCapture';
import Folder from './Folder';
import Note from './Note';
import { db, setupDatabaseAndSynchronizer, switchClient, simulateReadOnlyShareEnv } from '../testing/test-utils';

describe('ExternalNoteCapture', () => {
	let request: CaptureRequest;
	const context = () => ({ canWrite: () => true, beginCommit: async () => true });

	beforeEach(async () => {
		await setupDatabaseAndSynchronizer(1);
		await switchClient(1);
		await Folder.save({ title: 'Inbox' });
		request = { requestId: Note.generateUuid(), operation: 'create', folderSelector: 'Inbox', note: '', title: '', body: 'Gedanke: Grüße 👋\nZweite Zeile' };
	});

	it('creates a persistent note and replays its receipt without creating another note', async () => {
		const id = await ExternalNoteCapture.capture(request, context());
		expect(await ExternalNoteCapture.capture(request, context())).toBe(id);
		const notes = await Note.all();
		expect(notes).toHaveLength(1);
		expect(notes[0]).toMatchObject({ id, body: request.body, title: 'Gedanke: Grüße 👋' });
	});

	it('appends once and preserves the existing title and text', async () => {
		const folder = (await Folder.all())[0];
		const note = await Note.save({ parent_id: folder.id, title: 'Daily', body: 'Existing' });
		request = { ...request, operation: 'append', note: note.id };
		await ExternalNoteCapture.capture(request, context());
		await ExternalNoteCapture.capture(request, context());
		expect(await Note.load(note.id)).toMatchObject({ title: 'Daily', body: `Existing\n\n${request.body}` });
	});

	it.each(['', ' \n ', 'bad\0text'])('rejects invalid text before making a change: %p', async body => {
		await expect(ExternalNoteCapture.capture({ ...request, body }, context())).rejects.toMatchObject({ code: 'invalid-input' });
		expect(await Note.all()).toHaveLength(0);
	});

	it('rejects ambiguous notebooks instead of guessing', async () => {
		const parent = await Folder.save({ title: 'Parent' });
		await Folder.save({ title: 'Inbox', parent_id: parent.id });
		await expect(ExternalNoteCapture.capture(request, context())).rejects.toMatchObject({ code: 'ambiguous-target' });
	});

	it.each(['is_locked', 'encryption_applied', 'deleted_time', 'is_conflict'])('rejects unavailable append targets: %s', async field => {
		const folder = (await Folder.all())[0];
		const note = await Note.save({ parent_id: folder.id, title: 'Daily', body: 'Original' });
		await db().exec(`UPDATE notes SET ${field} = 1 WHERE id = ?`, [note.id]);
		await expect(ExternalNoteCapture.capture({ ...request, operation: 'append', note: note.id }, context())).rejects.toMatchObject({ code: 'unavailable-target' });
		expect((await Note.load(note.id)).body).toBe('Original');
	});

	it('does not overwrite an open editor', async () => {
		await expect(ExternalNoteCapture.capture(request, { ...context(), canWrite: () => false })).rejects.toMatchObject({ code: 'editor-busy' });
		expect(await Note.all()).toHaveLength(0);
	});

	it('does not save after cancellation', async () => {
		await expect(ExternalNoteCapture.capture(request, { ...context(), beginCommit: async () => false })).rejects.toMatchObject({ code: 'cancelled' });
		expect(await Note.all()).toHaveLength(0);
	});

	it('does not overwrite a note changed while preparing the capture', async () => {
		const folder = (await Folder.all())[0];
		const note = await Note.save({ parent_id: folder.id, title: 'Daily', body: 'Original' });
		await expect(ExternalNoteCapture.capture({ ...request, operation: 'append', note: note.id }, {
			...context(),
			beginCommit: async () => {
				await Note.save({ id: note.id, body: 'Changed by another writer' });
				return true;
			},
		})).rejects.toThrow();
		expect((await Note.load(note.id)).body).toBe('Changed by another writer');
	});

	it('rolls back the note if receipt insertion fails', async () => {
		await db().exec('CREATE TRIGGER reject_capture_receipt BEFORE INSERT ON key_values WHEN NEW.key LIKE \'siri.capture.%\' BEGIN SELECT RAISE(ABORT, \'Receipt failure\'); END');
		try {
			await expect(ExternalNoteCapture.capture(request, context())).rejects.toThrow('Receipt failure');
			expect(await Note.all()).toHaveLength(0);
		} finally {
			await db().exec('DROP TRIGGER reject_capture_receipt');
		}
	});

	it('respects read-only shared notebooks', async () => {
		const folder = (await Folder.all())[0];
		await Folder.save({ id: folder.id, share_id: 'share1' });
		simulateReadOnlyShareEnv('share1');
		await expect(ExternalNoteCapture.capture(request, context())).rejects.toThrow();
		expect(await Note.all()).toHaveLength(0);
	});

	it('rolls back the receipt when the note write fails', async () => {
		await db().exec('CREATE TRIGGER reject_capture_note BEFORE INSERT ON notes BEGIN SELECT RAISE(ABORT, \'Note failure\'); END');
		try {
			await expect(ExternalNoteCapture.capture(request, context())).rejects.toThrow('Note failure');
			const receipt = await db().selectOne('SELECT value FROM key_values WHERE key = ?', [`siri.capture.${request.requestId}`]);
			expect(receipt).toBeFalsy();
		} finally {
			await db().exec('DROP TRIGGER reject_capture_note');
		}
	});
});
