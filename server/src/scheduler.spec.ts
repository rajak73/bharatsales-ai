import { isSchedulerEnabled } from './scheduler';

describe('isSchedulerEnabled', () => {
  it('runs the jobs by default', () => {
    expect(isSchedulerEnabled({ NODE_ENV: 'production' } as any)).toBe(true);
    expect(isSchedulerEnabled({ NODE_ENV: 'production', SCHEDULER_ENABLED: 'true' } as any)).toBe(true);
  });

  it('can be switched off on extra instances', () => {
    for (const value of ['false', 'FALSE', '0', 'no', 'off', ' false ']) {
      expect(isSchedulerEnabled({ NODE_ENV: 'production', SCHEDULER_ENABLED: value } as any)).toBe(false);
    }
  });

  it('never runs under tests', () => {
    expect(isSchedulerEnabled({ NODE_ENV: 'test', SCHEDULER_ENABLED: 'true' } as any)).toBe(false);
  });
});
