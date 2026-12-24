/** @type {import('jest').Config} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  // Tests take well under a second. This is for a computer that is busy with other things: with
  // the default of 5 seconds, one slow test failed and took the ones after it down with it.
  testTimeout: 30_000,
};
