const baseConfig = require('../../jest.config.base.js');

module.exports = {
	...baseConfig,
	testEnvironment: 'node',
	testMatch: ['<rootDir>/services/siriCapture/CaptureRunner.test.ts'],
	transform: { '^.+\\.ts$': 'ts-jest' },
};
