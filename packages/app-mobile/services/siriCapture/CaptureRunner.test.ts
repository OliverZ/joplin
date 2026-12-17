import CaptureRunner, { CaptureBridge, CaptureState } from './CaptureRunner';
import type { CaptureRequest } from '@joplin/lib/models/ExternalNoteCapture';

describe('CaptureRunner', () => {
	const request: CaptureRequest = { requestId: 'a'.repeat(32), operation: 'create', folderSelector: 'Inbox', body: 'Text', title: '', note: '' };
	let state: CaptureState;
	let bridge: CaptureBridge;

	beforeEach(() => {
		state = { ready: true, unlocked: true, profileId: 'default', openNoteId: '' };
		bridge = {
			pendingRequests: jest.fn(async () => [request]),
			beginCommit: jest.fn(async () => true),
			complete: jest.fn(async () => {}),
		};
	});

	it('waits for initialization and the app lock before delivering content', async () => {
		const capture = jest.fn(async () => 'note-id');
		const runner = new CaptureRunner(bridge, () => state, capture, () => 'storage-error');
		state.ready = false;
		await runner.drain();
		expect(bridge.pendingRequests).not.toHaveBeenCalled();
		state.ready = true;
		state.unlocked = false;
		await runner.drain();
		expect(capture).not.toHaveBeenCalled();
		state.unlocked = true;
		await runner.drain();
		expect(capture).toHaveBeenCalledTimes(1);
		expect(bridge.complete).toHaveBeenCalledWith(request.requestId, 'saved');
	});

	it('rejects a request pinned to another profile', async () => {
		const capture = jest.fn(async () => 'note-id');
		const runner = new CaptureRunner(bridge, () => state, capture, () => 'storage-error');
		state.unlocked = false;
		await runner.drain();
		state.profileId = 'other';
		state.unlocked = true;
		await runner.drain();
		expect(capture).not.toHaveBeenCalled();
		expect(bridge.complete).toHaveBeenCalledWith(request.requestId, 'profile-changed');
	});

	it('rechecks the app lock immediately before commit', async () => {
		const runner = new CaptureRunner(bridge, () => state, async (_request, context) => {
			state.unlocked = false;
			expect(await context.beginCommit()).toBe(false);
			expect(context.canWrite('note-id')).toBe(false);
			throw new Error('locked');
		}, () => 'cancelled');
		await runner.drain();
		expect(bridge.beginCommit).not.toHaveBeenCalled();
		expect(bridge.complete).toHaveBeenCalledWith(request.requestId, 'cancelled');
	});

	it('allows creation with no open editor and blocks writing the open note', async () => {
		const runner = new CaptureRunner(bridge, () => state, async (_request, context) => {
			expect(await context.beginCommit()).toBe(true);
			state.openNoteId = 'target';
			expect(context.canWrite('target')).toBe(false);
			expect(context.canWrite('other')).toBe(true);
			return 'other';
		}, () => 'storage-error');
		await runner.drain();
		expect(bridge.beginCommit).toHaveBeenCalledTimes(1);
	});

	it('serializes overlapping drains', async () => {
		let release: ()=> void;
		const waiting = new Promise<void>(resolve => { release = resolve; });
		const capture = jest.fn(async () => { await waiting; return 'note-id'; });
		const runner = new CaptureRunner(bridge, () => state, capture, () => 'storage-error');
		const first = runner.drain();
		await Promise.resolve();
		await runner.drain();
		release();
		await first;
		expect(capture).toHaveBeenCalledTimes(1);
	});

	it('reports failures and stops after disposal', async () => {
		const runner = new CaptureRunner(bridge, () => state, async () => { throw new Error('disk full'); }, () => 'storage-error');
		await runner.drain();
		expect(bridge.complete).toHaveBeenCalledWith(request.requestId, 'storage-error');
		runner.dispose();
		await runner.drain();
		expect(bridge.pendingRequests).toHaveBeenCalledTimes(1);
	});
});
