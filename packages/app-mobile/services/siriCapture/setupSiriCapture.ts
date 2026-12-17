import { NativeModules, Platform } from 'react-native';
import ExternalNoteCapture, { CaptureError } from '@joplin/lib/models/ExternalNoteCapture';
import CaptureRunner, { CaptureBridge, CaptureState } from './CaptureRunner';

export default (state: ()=> CaptureState) => {
	const bridge: CaptureBridge | undefined = NativeModules.JoplinSiriCapture;
	if (Platform.OS !== 'ios' || !bridge) return () => {};
	const runner = new CaptureRunner(bridge, state, (request, context) => ExternalNoteCapture.capture(request, context), error => {
		return error instanceof CaptureError ? error.code : 'storage-error';
	});
	// Polling also recovers a request submitted before React Native has finished mounting.
	const drain = async () => {
		try {
			await runner.drain();
		} catch {
			// A failed bridge leaves the native timeout responsible for reporting the uncertain outcome.
		}
	};
	const timer = setInterval(() => { void drain(); }, 300);
	void drain();
	return () => {
		clearInterval(timer);
		runner.dispose();
	};
};
