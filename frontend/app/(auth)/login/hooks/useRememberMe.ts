'use client';

import { useEffect, useState } from 'react';

const REMEMBERED_EMAIL_KEY = 'rememberedEmail';

/**
 * The "remember me" box of the sign-in form. The address is kept in this browser
 * to fill the form next time; the password is left to the browser's own manager.
 */
export function useRememberMe(prefill: (email: string) => void) {
  const [rememberMe, setRememberMe] = useState(true);

  useEffect(() => {
    const email = localStorage.getItem(REMEMBERED_EMAIL_KEY);
    if (email) {
      prefill(email);
    }
  }, [prefill]);

  const saveEmail = (email: string) => {
    if (rememberMe) {
      localStorage.setItem(REMEMBERED_EMAIL_KEY, email);
    } else {
      localStorage.removeItem(REMEMBERED_EMAIL_KEY);
    }
  };

  return { rememberMe, setRememberMe, saveEmail };
}
