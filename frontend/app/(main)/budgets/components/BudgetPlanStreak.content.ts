import { type Dictionary, t } from 'intlayer';

/** The quiet line at the top of Budgets: months in a row that ended within the plan. */
const content = {
  key: 'budgetPlanStreak',
  content: {
    label: t({
      ru: 'Подряд в рамках плана:',
      en: 'In a row within your plan:',
      kk: 'Жоспар шегінде қатарынан:',
      de: 'In Folge im Rahmen Ihres Plans:',
      fr: "D'affilée dans votre plan :",
      es: 'Seguidos dentro de tu plan:',
      pt: 'Seguidos dentro do seu plano:',
      tr: 'Planınız içinde art arda:',
      uk: 'Поспіль у межах плану:',
      zh: '连续在计划内：',
      pl: 'Z rzędu w ramach planu:',
      it: 'Di fila entro il tuo piano:',
      sk: 'Po sebe v rámci plánu:',
      ja: '計画内で連続：',
      ko: '계획 안에서 연속:',
      hi: 'योजना के भीतर लगातार:',
      nl: 'Op rij binnen je plan:',
      sv: 'I rad inom din plan:',
      vi: 'Liên tiếp trong kế hoạch:',
      id: 'Berturut-turut sesuai rencana:',
      da: 'I træk inden for din plan:',
      nb: 'På rad innenfor planen din:',
      nn: 'På rad innanfor planen din:',
      fi: 'Peräkkäin suunnitelman sisällä:',
      is: 'Í röð innan áætlunar:',
      fo: 'Í røð innan ætlanina:',
      cs: 'Po sobě v rámci plánu:',
      bg: 'Подред в рамките на плана:',
      hr: 'Zaredom unutar plana:',
      sr: 'Узастопно у оквиру плана:',
      sl: 'Zapored v okviru načrta:',
      mk: 'Едноподруго во рамки на планот:',
      be: 'Запар у межах плана:',
      bs: 'Zaredom unutar plana:',
      hsb: 'Za sobu w ramiku plana:',
    }),
  },
} satisfies Dictionary;

export default content;
