import {
  NOTIFICATION_TRANSLATIONS,
  renderNotification as renderWithIcuSpaces,
} from '../../../../src/modules/notifications/notification-translations';

/** ICU puts thin and no-break spaces into ranges and amounts; compare them as plain spaces. */
const renderNotification = (...args: Parameters<typeof renderWithIcuSpaces>) => {
  const { title, message } = renderWithIcuSpaces(...args);
  return { title: title.replace(/\s/g, ' '), message: message.replace(/\s/g, ' ') };
};

describe('renderNotification', () => {
  const now = new Date('2026-10-15T09:00:00Z');
  const q3 = {
    period: { kind: 'taxPeriod', start: '2026-07-01', end: '2026-09-30' },
    range: { kind: 'dateRange', start: '2026-07-01', end: '2026-09-30' },
    dueDate: { kind: 'date', value: '2026-10-12' },
  } as const;

  it('writes a VAT reminder with the quarter and human dates, not ISO', () => {
    expect(renderNotification('en', 'tax.deadline.vat', q3, now)).toEqual({
      title: 'Q3 VAT return due soon',
      message: 'Q3 VAT return (Jul 1 – Sep 30) is due Oct 12.',
    });
    expect(renderNotification('en', 'tax.deadline.vat.overdue', q3, now)).toEqual({
      title: 'Q3 VAT return overdue',
      message: "Was due Oct 12 and isn't filed.",
    });
  });

  it('names a monthly period by its month and adds the year only when it is not this one', () => {
    const september = renderNotification(
      'en',
      'tax.deadline.vat',
      {
        period: { kind: 'taxPeriod', start: '2026-09-01', end: '2026-09-30' },
        range: { kind: 'dateRange', start: '2026-09-01', end: '2026-09-30' },
        dueDate: { kind: 'date', value: '2026-10-10' },
      },
      now,
    );
    expect(september.title).toBe('September VAT return due soon');

    const lastYear = renderNotification(
      'en',
      'tax.deadline.vat.overdue',
      {
        period: { kind: 'taxPeriod', start: '2025-10-01', end: '2025-12-31' },
        dueDate: { kind: 'date', value: '2026-02-10' },
      },
      now,
    );
    expect(lastYear).toEqual({
      title: 'Q4 2025 VAT return overdue',
      message: "Was due Feb 10 and isn't filed.",
    });
  });

  it('formats dates in the recipient locale', () => {
    const { title, message } = renderNotification('de', 'tax.deadline.vat', q3, now);
    expect(title).toBe('USt-Voranmeldung Q3 bald fällig');
    expect(message).toContain('ist am 12. Okt. fällig');
    expect(message).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    // The abbreviated month's dot doubles as the full stop.
    expect(renderNotification('ru', 'tax.deadline.vat', q3, now).message).toBe(
      'Декларацию по НДС за 3-й квартал (1 июл. – 30 сент.) нужно подать до 12 окт.',
    );
  });

  it('lists upcoming charges with money in the locale format', () => {
    const charges = {
      charges: {
        kind: 'charges',
        items: [
          { name: 'Dropbox', amount: '11.99', currency: 'EUR' },
          { name: 'Adobe Creative Cloud', amount: 66.45, currency: 'EUR' },
        ],
      },
    } as const;
    expect(renderNotification('en', 'subscription.upcoming', charges, now).message).toBe(
      'Dropbox €11.99 and Adobe Creative Cloud €66.45 are due soon',
    );
    expect(renderNotification('de', 'subscription.upcoming', charges, now).message).toBe(
      'Dropbox 11,99 € und Adobe Creative Cloud 66,45 € werden bald abgebucht',
    );
  });

  it('names the day of each upcoming charge', () => {
    const one = {
      charges: {
        kind: 'charges',
        items: [{ name: 'Example Music', amount: 10, currency: 'USD', date: '2026-10-18' }],
      },
    } as const;
    expect(renderNotification('en', 'subscription.upcoming.one', one, now).message).toBe(
      'Example Music $10.00 (Oct 18) is due soon',
    );
  });

  it('says how much of how much a budget spent, in its currency and for its period', () => {
    const params = {
      budgetName: 'Food',
      percentUsed: 217,
      spent: { kind: 'money', amount: 434, currency: 'EUR' },
      limit: { kind: 'money', amount: 200, currency: 'EUR' },
      period: { kind: 'periods', items: [{ start: '2026-10-01', end: '2026-10-31' }] },
    } as const;
    expect(renderNotification('en', 'budget.exceeded', params, now).message).toBe(
      'Budget "Food" is over its limit for October: €434.00 spent of its €200.00 limit (217%)',
    );
    expect(renderNotification('en', 'budget.warning', { ...params, percentUsed: 85 }, now).message).toBe(
      'Budget "Food" has reached 85% of its limit for October: €434.00 spent of its €200.00 limit',
    );
    for (const locale of Object.keys(NOTIFICATION_TRANSLATIONS)) {
      for (const key of ['budget.exceeded', 'budget.warning'] as const) {
        const { message } = renderNotification(locale, key, params, now);
        expect(message, `${locale} ${key}`).not.toMatch(/[{}]/);
        expect(message, `${locale} ${key}`).toMatch(/434/);
        expect(message, `${locale} ${key}`).toMatch(/200/);
      }
    }
  });

  it('names the country instead of its code in the official-rates notice', () => {
    expect(
      renderNotification('en', 'tax.rates.official', { country: { kind: 'region', code: 'DE' } }, now)
        .message,
    ).toBe('Official VAT rates for Germany differ from yours. Review them in tax settings.');
  });

  it('says how much is owed and since when for an overdue payable', () => {
    expect(
      renderNotification(
        'en',
        'payable.overdue',
        {
          vendor: 'Steuerberatung Schmidt & Partner',
          amount: { kind: 'money', amount: 297.5, currency: 'EUR' },
          dueDate: { kind: 'date', value: '2026-10-15' },
        },
        now,
      ).message,
    ).toBe('€297.50 to Steuerberatung Schmidt & Partner was due Oct 15');
  });

  const goal = {
    goal: 'Kayak',
    pace: { kind: 'money', amount: 400, currency: 'EUR' },
    required: { kind: 'money', amount: 650, currency: 'EUR' },
    free: { kind: 'money', amount: 500, currency: 'EUR' },
    remaining: { kind: 'money', amount: 1800, currency: 'EUR' },
    months: 3,
    dueDate: { kind: 'date', value: '2027-07-01' },
    forecast: { kind: 'taxPeriod', start: '2027-09-01', end: '2027-09-30' },
    note: '',
  } as const;
  const spike = {
    kind: 'categorySpike',
    category: 'Restaurants',
    since: '2026-10-01',
    amount: 640,
    usual: 400,
    currency: 'EUR',
  } as const;

  it('does not name a month that is more than a lifetime away', () => {
    const far = { ...goal, forecast: { kind: 'moreThanYears', years: 100 } } as const;
    expect(renderNotification('en', 'goal.behind', far, now).message).toContain('Forecast: > 100 years.');
    expect(renderNotification('ru', 'goal.behind', far, now).message).toContain('Прогноз: > 100 лет.');
  });

  it('says what a goal gets, what it needs and when it would really arrive', () => {
    expect(renderNotification('en', 'goal.behind', goal, now)).toEqual({
      title: '“Kayak” will miss its date at this pace',
      message:
        'Set aside a month: €400.00, needed: €650.00. Forecast: September 2027. Target date: Jul 1, 2027.',
    });
    expect(renderNotification('ru', 'goal.behind', goal, now).message).toBe(
      'Откладывается в месяц: 400,00 €, нужно: 650,00 €. Прогноз: сентябрь 2027 г. Срок: 1 июл. 2027 г.',
    );
  });

  it('adds the unusual category as a sentence of its own', () => {
    const { message } = renderNotification('en', 'goal.stalled', { ...goal, note: spike }, now);
    expect(message).toMatch(
      /Jul 1, 2027\. Separately: spending on “Restaurants” since Oct 1 is €640\.00, a usual month is about €400\.00\.$/,
    );
  });

  it('fills every goal message in every locale', () => {
    for (const locale of Object.keys(NOTIFICATION_TRANSLATIONS)) {
      for (const key of ['goal.behind', 'goal.stalled', 'goal.not_feasible', 'goal.overdue'] as const) {
        const { title, message } = renderNotification(locale, key, { ...goal, note: spike }, now);
        expect(title, `${locale} ${key}`).toContain('Kayak');
        expect(`${title} ${message}`, `${locale} ${key}`).not.toMatch(/[{}]|\.\./);
        expect(message.includes('Restaurants'), `${locale} ${key}`).toBe(key !== 'goal.overdue');
      }
    }
  });

  // "Member One imported 1 transactions" (#1815): the count stands after a label, so no
  // noun or verb has to agree with it. Languages that do not inflect for a number keep it.
  it('counts imported transactions after a label, so one import never reads "1 transactions"', () => {
    const params = { actorName: 'Member One', transactionCount: 1 };
    expect(renderNotification('en', 'import.committed', params, now).message).toBe(
      'Transactions imported by Member One: 1',
    );
    const inSentence = new Set(['ja', 'zh', 'ko', 'vi', 'id', 'tr', 'kk']);
    for (const [locale, map] of Object.entries(NOTIFICATION_TRANSLATIONS)) {
      if (inSentence.has(locale)) continue;
      expect({ locale, message: map['import.committed'].message }).toEqual({
        locale,
        message: expect.stringMatching(/:\s\{\{transactionCount\}\}$/),
      });
    }
  });

  it('has every changed key in every locale, with no ISO placeholders left', () => {
    for (const [locale, map] of Object.entries(NOTIFICATION_TRANSLATIONS)) {
      for (const key of [
        'subscription.upcoming',
        'subscription.upcoming.one',
        'tax.deadline.vat',
        'tax.deadline.vat.overdue',
        'tax.rates.official',
        'payable.overdue',
        'payable.due_soon',
      ] as const) {
        const entry = map[key];
        expect({ locale, key, ok: Boolean(entry?.title && entry?.message) }).toEqual({
          locale,
          key,
          ok: true,
        });
        expect(`${entry.title} ${entry.message}`).not.toMatch(
          /\{\{(periodStart|periodEnd|details|returnName)\}\}/,
        );
      }
    }
  });
});
