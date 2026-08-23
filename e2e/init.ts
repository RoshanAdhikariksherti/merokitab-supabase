import { detox } from 'detox';

beforeAll(async () => {
  await detox.init();
}, 300000);

afterAll(async () => {
  await detox.cleanup();
});
