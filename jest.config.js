/** App code tests (jest-expo). Database tests run under Vitest: see vitest.config.ts. */
module.exports = {
  projects: [
    {
      displayName: 'app',
      preset: 'jest-expo',
      roots: ['<rootDir>/src'],
      setupFiles: ['<rootDir>/jest.tz.js'],
    }
  ],
};
