import { isBackgroundJobsDisabled, stopBackgroundJobs } from './background-jobs.util';

describe('isBackgroundJobsDisabled', () => {
  it('chỉ tắt khi đặt true / 1', () => {
    expect(isBackgroundJobsDisabled({})).toBe(false);
    expect(isBackgroundJobsDisabled({ DISABLE_BACKGROUND_JOBS: '' })).toBe(false);
    expect(isBackgroundJobsDisabled({ DISABLE_BACKGROUND_JOBS: 'false' })).toBe(false);
    expect(isBackgroundJobsDisabled({ DISABLE_BACKGROUND_JOBS: ' TRUE ' })).toBe(true);
    expect(isBackgroundJobsDisabled({ DISABLE_BACKGROUND_JOBS: '1' })).toBe(true);
  });
});

describe('stopBackgroundJobs', () => {
  it('dừng mọi cron đã đăng ký', () => {
    const a = { stop: jest.fn() };
    const b = { stop: jest.fn() };
    const registry = { getCronJobs: () => new Map([['a', a], ['b', b]]) } as never;
    const logger = { warn: jest.fn() };
    expect(stopBackgroundJobs(registry, logger)).toBe(2);
    expect(a.stop).toHaveBeenCalled();
    expect(b.stop).toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });
});
