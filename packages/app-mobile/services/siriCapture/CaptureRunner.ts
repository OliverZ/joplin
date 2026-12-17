import type { CaptureRequest } from '@joplin/lib/models/ExternalNoteCapture';

export interface CaptureBridge {
	pendingRequests(): Promise<CaptureRequest[]>;
	beginCommit(requestId: string): Promise<boolean>;
	complete(requestId: string, status: string): Promise<void>;
}

export interface CaptureState {
	ready: boolean;
	unlocked: boolean;
	profileId: string;
	openNoteId: string;
}

interface CaptureContext {
	canWrite(noteId: string): boolean;
	beginCommit(): Promise<boolean>;
}

type Capture = (request: CaptureRequest, context: CaptureContext)=> Promise<string>;
type ErrorStatus = (error: unknown)=> string;

export default class CaptureRunner {
	private running = false;
	private disposed = false;
	private requestProfiles = new Map<string, string>();

	public constructor(private bridge: CaptureBridge, private state: ()=> CaptureState, private capture: Capture, private errorStatus: ErrorStatus) {}

	public dispose() {
		this.disposed = true;
	}

	public async drain() {
		if (this.running || this.disposed) return;
		this.running = true;
		try {
			const state = this.state();
			if (!state.ready || !state.profileId) return;
			const requests = await this.bridge.pendingRequests();
			const pendingIds = new Set(requests.map(request => request.requestId));
			for (const id of this.requestProfiles.keys()) {
				if (!pendingIds.has(id)) this.requestProfiles.delete(id);
			}
			for (const request of requests) {
				if (this.disposed) return;
				if (!this.requestProfiles.has(request.requestId)) this.requestProfiles.set(request.requestId, state.profileId);
				const profileId = this.requestProfiles.get(request.requestId);
				const canWrite = (noteId: string) => {
					const current = this.state();
					return !this.disposed && current.ready && current.unlocked && current.profileId === profileId && current.openNoteId !== '*' && (!noteId || current.openNoteId !== noteId);
				};
				if (this.state().profileId !== profileId) {
					await this.bridge.complete(request.requestId, 'profile-changed');
					continue;
				}
				if (!this.state().unlocked) continue;
				let status = 'saved';
				try {
					await this.capture(request, {
						canWrite,
						beginCommit: async () => {
							if (!canWrite('')) return false;
							return this.bridge.beginCommit(request.requestId);
						},
					});
				} catch (error) {
					status = this.errorStatus(error);
				}
				await this.bridge.complete(request.requestId, status);
			}
		} finally {
			this.running = false;
		}
	}
}
