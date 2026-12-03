/** Two projects: app code (jest-expo) and database tests (node, hit a Neon test branch). */
module.exports = {
  projects: [
    {
      displayName: 'app',
      preset: 'jest-expo',
      roots: ['<rootDir>/src'],
      setupFiles: ['<rootDir>/jest.tz.js'],
    },
    {
      displayName: 'db',
      testEnvironment: 'node',
      roots: ['<rootDir>/tests/db'],
      transform: { '^.+\\.tsx?$': ['babel-jest', { presets: ['babel-preset-expo'] }] },
    },
  ],
};
