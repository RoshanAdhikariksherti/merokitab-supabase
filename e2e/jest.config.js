module.exports = {
  testTimeout: 180000,
  maxWorkers: 1,
  testMatch: ['**/*.e2e.ts'],
  transform: {
    '^.+\\.ts$': ['babel-jest', { configFile: './babel.config.cjs' }],
  },
  setupFilesAfterEnv: ['<rootDir>/init.ts'],
  reporters: ['<rootDir>/../node_modules/detox/runners/jest/reporter.js'],
  testEnvironment: '<rootDir>/../node_modules/detox/runners/jest/testEnvironment/index.js',
  verbose: true,
};
