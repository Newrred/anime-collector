import { publicSnapshot } from '../../tests/unit/publicCapacity.fixture.mjs';

const totalStorageBytes = Number(process.env.FIXTURE_TOTAL_BYTES);
if (![979_999_999, 980_000_000].includes(totalStorageBytes)) {
  throw new Error('UNEXPECTED_TEST_CAPACITY');
}

let requests = 0;
globalThis.fetch = async url => {
  requests++;
  if (url.href !== 'https://storage-alert-fixture.invalid/api/private-image-observe' || requests !== 1) {
    throw new Error('UNEXPECTED_TEST_REQUEST');
  }
  return Response.json({
    observedAt: new Date().toISOString(),
    storedBytes: 450_000,
    reservedBytes: 450_000,
    globalReadBytes: 0,
    publicCapacity: publicSnapshot({ totalStoredBytes: totalStorageBytes }),
  });
};
process.on('exit', () => {
  if (requests !== 1) {
    console.error('UNEXPECTED_TEST_REQUEST_COUNT');
    process.exitCode = 2;
  }
});
