// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { USER_FORMAT_EVENT } from '@/app/lib/user-format-store';
import { storeOnboardedUser } from './onboarding-submit';

describe('storeOnboardedUser', () => {
  afterEach(() => window.localStorage.clear());

  it('stores the user, then tells the open views their date settings changed', () => {
    const heard = vi.fn(() => window.localStorage.getItem('user'));
    window.addEventListener(USER_FORMAT_EVENT, heard);

    storeOnboardedUser({ locale: 'en', firstDayOfWeek: 0 } as never);
    window.removeEventListener(USER_FORMAT_EVENT, heard);

    expect(heard).toHaveBeenCalledTimes(1);
    expect(JSON.parse(heard.mock.results[0].value as string)).toMatchObject({ firstDayOfWeek: 0 });
  });
});
