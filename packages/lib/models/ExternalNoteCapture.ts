import { Mutex } from 'async-mutex';
import BaseModel from '../BaseModel';
import Note from './Note';
import Folder from './Folder';
import Setting from './Setting';
import { NoteEntity } from '../services/database/types';

export interface CaptureRequest {
	requestId: string;
	operation: 'create' | 'append';
	folderSelector: string;
	note: string;
	title: string;
	body: string;
}

export type CaptureErrorCode = 'invalid-input' | 'unavailable-target' | 'ambiguous-target' | 'editor-busy' | 'cancelled';

export class CaptureError extends Error {
	public constructor(public readonly code: CaptureErrorCode) {
		super(code);
	}
}

interface CaptureContext {
	canWrite: (noteId: string)=> boolean;
	beginCommit: ()=> Promise<boolean>;
}

const receiptPrefix = 'siri.capture.';
const receiptLifetime = 7 * 24 * 60 * 60 * 1000;
const mutex = new Mutex();

export default class ExternalNoteCapture extends BaseModel {
	public static async capture(request: CaptureRequest, context: CaptureContext) {
		const release = await mutex.acquire();
		try {
			this.validate(request);
			const receiptKey = `${receiptPrefix}${request.requestId}`;
			const receipt = await this.db().selectOne('SELECT value FROM key_values WHERE key = ?', [receiptKey]) as { value: string } | undefined;
			if (receipt) return receipt.value;

			const folders = await Folder.all({ includeDeleted: false });
			const byId = /^[a-f0-9]{32}$/.test(request.folderSelector);
			const matches = folders.filter(folder => byId ? folder.id === request.folderSelector : folder.title === request.folderSelector);
			if (matches.length > 1) throw new CaptureError('ambiguous-target');
			const folder = matches[0];
			if (!folder || folder.encryption_applied || folder.deleted_time) throw new CaptureError('unavailable-target');
			const ancestors = new Set([folder.id]);
			let parentId = folder.parent_id;
			while (parentId) {
				const parent = folders.find(item => item.id === parentId);
				if (!parent || parent.encryption_applied || ancestors.has(parentId)) throw new CaptureError('unavailable-target');
				ancestors.add(parentId);
				parentId = parent.parent_id;
			}

			let note: NoteEntity;
			if (request.operation === 'append') {
				const notes = await Folder.notes(folder.id, { fields: ['id', 'title'] });
				const byId = /^[a-f0-9]{32}$/.test(request.note);
				const matches = notes.filter(note => byId ? note.id === request.note : note.title === request.note);
				if (matches.length > 1) throw new CaptureError('ambiguous-target');
				if (!matches.length) throw new CaptureError('unavailable-target');
				note = await Note.load(matches[0].id);
				if (!note || note.is_locked || note.encryption_applied || note.deleted_time || note.is_conflict || note.markup_language !== 1) {
					throw new CaptureError('unavailable-target');
				}
			} else {
				note = { id: Note.generateUuid(), parent_id: folder.id };
			}

			if (!context.canWrite(note.id)) throw new CaptureError('editor-busy');
			let order: number;
			if (request.operation === 'create' && Setting.value('notes.sortOrder.field') === 'order') {
				order = await Note.getNextOrderValue(folder.id);
			}
			if (!await context.beginCommit()) throw new CaptureError('cancelled');
			if (!context.canWrite(note.id)) throw new CaptureError('editor-busy');

			const unchanged = request.operation === 'append' ? {
				sql: 'SELECT 1 FROM notes WHERE id = ? AND updated_time = ? AND body = ? AND parent_id = ? AND markup_language = 1 AND is_locked = 0 AND encryption_applied = 0 AND deleted_time = 0 AND is_conflict = 0',
				params: [note.id, note.updated_time, note.body, folder.id],
			} : {
				sql: 'SELECT 1 FROM folders WHERE id = ? AND encryption_applied = 0 AND deleted_time = 0',
				params: [folder.id],
			};
			// The NOT NULL constraint aborts the transaction if the target changed since it was loaded.
			const receiptQuery = {
				sql: `INSERT INTO key_values (key, value, type, updated_time) VALUES (?, CASE WHEN EXISTS (${unchanged.sql}) THEN ? ELSE NULL END, 2, ?)`,
				params: [receiptKey, ...unchanged.params, note.id, Date.now()],
			};
			await Note.save({
				id: note.id,
				parent_id: folder.id,
				body: request.operation === 'append' && note.body ? `${note.body}\n\n${request.body}` : request.body,
				...(request.operation === 'create' ? { title: request.title || Array.from(request.body.split('\n')[0]).slice(0, 80).join('') } : {}),
				...(order !== undefined ? { order } : {}),
			}, {
				isNew: request.operation === 'create',
				userSideValidation: true,
				previousQueries: [receiptQuery],
				nextQueries: [
					{
						sql: 'DELETE FROM key_values WHERE key LIKE ? AND updated_time < ?',
						params: [`${receiptPrefix}%`, Date.now() - receiptLifetime],
					},
				],
			});
			return note.id;
		} finally {
			release();
		}
	}

	private static validate(request: CaptureRequest) {
		if (!request || !/^[a-f0-9]{32}$/.test(request.requestId)
			|| !['create', 'append'].includes(request.operation)
			|| ![request.folderSelector, request.note, request.title, request.body].every(value => typeof value === 'string' && !value.includes('\0'))
			|| !request.folderSelector.trim() || !request.body.trim() || request.body.length > 100000
			|| request.title.length > 4096 || request.folderSelector.length > 4096 || request.note.length > 4096
			|| (request.operation === 'append' && !request.note.trim())) {
			throw new CaptureError('invalid-input');
		}
	}
}
