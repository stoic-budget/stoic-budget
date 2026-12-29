import { formatParam, type NotificationParams } from './notification-params';

export type NotificationMessageKey =
  | 'statement.uploaded'
  | 'import.committed'
  | 'category.created'
  | 'category.updated'
  | 'category.deleted'
  | 'note.mentioned'
  | 'member.invited'
  | 'member.joined'
  | 'data.deleted'
  | 'workspace.updated'
  | 'parsing.error'
  | 'parsing.error.named'
  | 'parsing.locked'
  | 'parsing.locked.named'
  | 'parsing.damaged'
  | 'parsing.damaged.named'
  | 'parsing.unreadable'
  | 'parsing.unreadable.named'
  | 'import.failed'
  | 'import.failed.named'
  | 'backup.failed'
  | 'transactions.uncategorized'
  | 'receipt.uncategorized'
  | 'receipt.uncategorized.named'
  | 'payable.marked_paid'
  | 'payable.overdue'
  | 'payable.due_soon'
  | 'budget.exceeded'
  | 'budget.exceeded.past'
  | 'budget.warning'
  | 'budget.exceeded.carried_in'
  | 'budget.exceeded.overspent_in'
  | 'budget.exceeded.nothing_left'
  | 'budget.warning.carried_in'
  | 'budget.warning.overspent_in'
  | 'goal.behind'
  | 'goal.stalled'
  | 'goal.not_feasible'
  | 'goal.overdue'
  | 'monthly.recap'
  | 'monthly.recap.plain'
  | 'subscription.detected'
  | 'subscription.upcoming'
  | 'subscription.upcoming.one'
  | 'subscription.price_changed'
  | 'tax.threshold.warning'
  | 'tax.threshold.reached'
  | 'tax.deadline.vat'
  | 'tax.deadline.vat.overdue'
  | 'tax.deadline.income'
  | 'tax.rates.official'
  | 'review.waiting'
  | 'rule.matched'
  | 'rule.matched.no_account'
  | 'rule.matched.more';

interface TranslationEntry {
  title: string;
  message: string;
}

type TranslationMap = Record<NotificationMessageKey, TranslationEntry>;

const ru: TranslationMap = {
  'rule.matched': {
    title: 'Сработало правило «{{rule}}»',
    message: '{{payee}}, {{amount}}, счёт {{account}}',
  },
  'rule.matched.no_account': {
    title: 'Сработало правило «{{rule}}»',
    message: '{{payee}}, {{amount}}',
  },
  'rule.matched.more': {
    title: 'Сработало правило «{{rule}}»',
    message: 'Ещё новых строк: {{count}}',
  },
  'subscription.price_changed': {
    title: 'Подписка подорожала',
    message:
      '{{vendor}}: было {{previous}}, стало {{current}} {{currency}} ({{delta}} за списание, {{yearly}} в год)',
  },
  'review.waiting': {
    title: 'Ждут разбора',
    message: '{{count}} элементов ждут решения во входящих на разбор',
  },
  'note.mentioned': {
    title: 'Вас упомянули в заметке',
    message: '{{actorName}} упомянул(а) вас: {{excerpt}}',
  },
  'statement.uploaded': {
    title: 'Загружена выписка',
    message: '{{actorName}} загрузил(а) выписку "{{statementName}}"',
  },
  'import.committed': {
    title: 'Импорт завершен',
    message: '{{actorName}} импортировал(а) транзакций: {{transactionCount}}',
  },
  'category.created': {
    title: 'Создана категория',
    message: '{{actorName}} создал(а) категорию "{{categoryName}}"',
  },
  'category.updated': {
    title: 'Изменена категория',
    message: '{{actorName}} изменил(а) категорию "{{categoryName}}"',
  },
  'category.deleted': {
    title: 'Удалена категория',
    message: '{{actorName}} удалил(а) категорию "{{categoryName}}"',
  },
  'member.invited': {
    title: 'Приглашен новый участник',
    message: '{{actorName}} пригласил(а) {{invitedEmail}}',
  },
  'member.joined': {
    title: 'Участник присоединился',
    message: '{{memberName}} присоединился(ась) к workspace',
  },
  'data.deleted': { title: 'Удалены данные', message: '{{actorName}} удалил(а) {{count}} записей' },
  'workspace.updated': {
    title: 'Изменены настройки workspace',
    message: '{{actorName}} обновил(а) настройки workspace',
  },
  'parsing.error': { title: 'Ошибка парсинга выписки', message: 'Не удалось обработать выписку' },
  'parsing.error.named': {
    title: 'Ошибка парсинга выписки',
    message: 'Не удалось обработать выписку "{{statementName}}"',
  },
  'parsing.locked': {
    title: 'Выписка защищена паролем',
    message: 'Файл выписки защищён паролем. Загрузите копию без пароля',
  },
  'parsing.locked.named': {
    title: 'Выписка защищена паролем',
    message: 'Файл "{{statementName}}" защищён паролем. Загрузите копию без пароля',
  },
  'parsing.damaged': {
    title: 'Файл выписки повреждён',
    message: 'Файл выписки повреждён, его нельзя прочитать. Скачайте его заново в банке',
  },
  'parsing.damaged.named': {
    title: 'Файл выписки повреждён',
    message:
      'Файл "{{statementName}}" повреждён, его нельзя прочитать. Скачайте его заново в банке',
  },
  'parsing.unreadable': {
    title: 'Файл выписки не читается здесь',
    message:
      'Файл выписки не удаётся прочитать здесь. Откройте его в другой программе для PDF, например в Firefox, распечатайте в новый PDF и загрузите его',
  },
  'parsing.unreadable.named': {
    title: 'Файл выписки не читается здесь',
    message:
      'Файл "{{statementName}}" не удаётся прочитать здесь. Откройте его в другой программе для PDF, например в Firefox, распечатайте в новый PDF и загрузите его',
  },
  'import.failed': { title: 'Ошибка импорта', message: 'Импорт завершился с ошибкой' },
  'backup.failed': {
    title: 'Резервная копия не создана',
    message:
      'Плановая резервная копия «{{workspace}}» не создалась. Откройте настройки резервного копирования, чтобы узнать причину',
  },
  'import.failed.named': {
    title: 'Ошибка импорта',
    message: 'Импорт выписки "{{statementName}}" завершился с ошибкой',
  },
  'transactions.uncategorized': {
    title: 'Транзакции без категории',
    message: '{{count}} транзакций требуют выбора категории',
  },
  'receipt.uncategorized': { title: 'Чек без категории', message: 'Найден чек без категории' },
  'receipt.uncategorized.named': {
    title: 'Чек без категории',
    message: 'Чек "{{receiptName}}" не имеет категории',
  },
  'payable.marked_paid': { title: 'Платёж оплачен', message: '{{vendor}} отмечен как оплаченный' },
  'payable.overdue': {
    title: 'Платёж просрочен',
    message: '{{vendor}}: {{amount}}, срок оплаты был {{dueDate}}',
  },
  'payable.due_soon': {
    title: 'Скоро срок оплаты',
    message: '{{vendor}}: {{amount}}, срок оплаты {{dueDate}}',
  },
  'budget.exceeded': {
    title: 'Бюджет превышен',
    message:
      'Бюджет "{{budgetName}}" превышен за {{period}}: потрачено {{spent}} из {{limit}} ({{percentUsed}}%)',
  },
  'budget.exceeded.past': {
    title: 'Бюджет был превышен',
    message: 'Бюджет "{{budgetName}}" вышел за лимит за {{period}}',
  },
  'budget.warning': {
    title: 'Предупреждение о бюджете',
    message:
      'Бюджет "{{budgetName}}" достиг {{percentUsed}}% лимита за {{period}}: потрачено {{spent}} из {{limit}}',
  },
  'budget.exceeded.carried_in': {
    title: 'Бюджет превышен',
    message:
      'Бюджет "{{budgetName}}" превышен за {{period}}: потрачено {{spent}} из доступных {{available}}, {{percentUsed}}% (лимит {{limit}} + {{carried}} перенесено из прошлых периодов)',
  },
  'budget.exceeded.overspent_in': {
    title: 'Бюджет превышен',
    message:
      'Бюджет "{{budgetName}}" превышен за {{period}}: потрачено {{spent}} из доступных {{available}}, {{percentUsed}}% (лимит {{limit}} − {{carried}} перерасхода прошлых периодов)',
  },
  'budget.exceeded.nothing_left': {
    title: 'Бюджет превышен',
    message:
      'В бюджете "{{budgetName}}" на {{period}} ничего не осталось: перерасход прошлых периодов {{carried}} перенесён и съел весь лимит {{limit}}. Потрачено: {{spent}}',
  },
  'budget.warning.carried_in': {
    title: 'Предупреждение о бюджете',
    message:
      'Бюджет "{{budgetName}}" достиг {{percentUsed}}% доступного за {{period}}: потрачено {{spent}} из доступных {{available}} (лимит {{limit}} + {{carried}} перенесено из прошлых периодов)',
  },
  'budget.warning.overspent_in': {
    title: 'Предупреждение о бюджете',
    message:
      'Бюджет "{{budgetName}}" достиг {{percentUsed}}% доступного за {{period}}: потрачено {{spent}} из доступных {{available}} (лимит {{limit}} − {{carried}} перерасхода прошлых периодов)',
  },
  'goal.behind': {
    title: '«{{goal}}»: в таком темпе к сроку не успеть',
    message:
      'Откладывается в месяц: {{pace}}, нужно: {{required}}. Прогноз: {{forecast}}. Срок: {{dueDate}}.{{note}}',
  },
  'goal.stalled': {
    title: '«{{goal}}» не растёт',
    message:
      'За последние полные месяцы ({{months}}) накопления не выросли. Нужно в месяц: {{required}}. Срок: {{dueDate}}.{{note}}',
  },
  'goal.not_feasible': {
    title: '«{{goal}}»: срок нереалистичен',
    message:
      'Нужно в месяц: {{required}}, свободно после бюджетов: {{free}}. Срок: {{dueDate}}. Можно сдвинуть срок или уменьшить сумму цели.{{note}}',
  },
  'goal.overdue': {
    title: '«{{goal}}»: срок прошёл',
    message: 'Срок был {{dueDate}}. Осталось накопить: {{remaining}}.',
  },
  'monthly.recap': {
    title: '{{month}}: итоги месяца',
    message:
      'Доходы {{income}}, расходы {{spent}}, итог {{net}}. Сильнее всего изменились: {{changes}}. Строк ждёт в Review: {{waiting}}.',
  },
  'monthly.recap.plain': {
    title: '{{month}}: итоги месяца',
    message:
      'Доходы {{income}}, расходы {{spent}}, итог {{net}}. Строк ждёт в Review: {{waiting}}.',
  },
  'subscription.detected': {
    title: 'Обнаружены подписки',
    message: 'Обнаружены регулярные платежи: {{vendors}}',
  },
  'subscription.upcoming': {
    title: 'Предстоящие списания',
    message: 'Скоро спишутся: {{charges}}',
  },
  'subscription.upcoming.one': {
    title: 'Предстоящее списание',
    message: 'Скоро спишется: {{charges}}',
  },
  'tax.threshold.warning': {
    title: 'Порог регистрации по налогу',
    message: 'Оборот достиг {{percentUsed}}% порога регистрации ({{threshold}} {{currency}})',
  },
  'tax.threshold.reached': {
    title: 'Порог регистрации достигнут',
    message: 'Оборот достиг порога регистрации {{threshold}} {{currency}}',
  },
  'tax.deadline.vat': {
    title: 'Скоро срок декларации по НДС за {{period}}',
    message: 'Декларацию по НДС за {{period}} ({{range}}) нужно подать до {{dueDate}}.',
  },
  'tax.deadline.vat.overdue': {
    title: 'Просрочена декларация по НДС за {{period}}',
    message: 'Срок был {{dueDate}}, декларация не подана.',
  },
  'tax.deadline.income': {
    title: 'Скоро срок декларации о доходах',
    message: '{{returnName}} за {{taxYear}}: срок подачи {{dueDate}}',
  },
  'tax.rates.official': {
    title: 'Официальные ставки НДС отличаются от ваших',
    message:
      'Официальные ставки НДС ({{country}}) отличаются от ваших. Проверьте их в налоговых настройках.',
  },
};

const en: TranslationMap = {
  'rule.matched': {
    title: 'Rule “{{rule}}” matched',
    message: '{{payee}}, {{amount}}, account {{account}}',
  },
  'rule.matched.no_account': {
    title: 'Rule “{{rule}}” matched',
    message: '{{payee}}, {{amount}}',
  },
  'rule.matched.more': {
    title: 'Rule “{{rule}}” matched',
    message: 'More new rows: {{count}}',
  },
  'subscription.price_changed': {
    title: 'Subscription price changed',
    message:
      '{{vendor}}: {{previous}} → {{current}} {{currency}} ({{delta}} per charge, {{yearly}} a year)',
  },
  'review.waiting': {
    title: 'Items waiting for review',
    message: '{{count}} items are waiting in the review inbox',
  },
  'note.mentioned': {
    title: 'You were mentioned in a note',
    message: '{{actorName}} mentioned you: {{excerpt}}',
  },
  'statement.uploaded': {
    title: 'Statement uploaded',
    message: '{{actorName}} uploaded statement "{{statementName}}"',
  },
  'import.committed': {
    title: 'Import completed',
    message: 'Transactions imported by {{actorName}}: {{transactionCount}}',
  },
  'category.created': {
    title: 'Category created',
    message: '{{actorName}} created category "{{categoryName}}"',
  },
  'category.updated': {
    title: 'Category updated',
    message: '{{actorName}} updated category "{{categoryName}}"',
  },
  'category.deleted': {
    title: 'Category deleted',
    message: '{{actorName}} deleted category "{{categoryName}}"',
  },
  'member.invited': {
    title: 'New member invited',
    message: '{{actorName}} invited {{invitedEmail}}',
  },
  'member.joined': { title: 'Member joined', message: '{{memberName}} joined the workspace' },
  'data.deleted': { title: 'Data deleted', message: '{{actorName}} deleted {{count}} records' },
  'workspace.updated': {
    title: 'Workspace settings updated',
    message: '{{actorName}} updated workspace settings',
  },
  'parsing.error': { title: 'Statement parsing error', message: 'Failed to process statement' },
  'parsing.error.named': {
    title: 'Statement parsing error',
    message: 'Failed to process statement "{{statementName}}"',
  },
  'parsing.locked': {
    title: 'Statement locked with a password',
    message: 'The statement file is locked with a password. Upload a copy without the password',
  },
  'parsing.locked.named': {
    title: 'Statement locked with a password',
    message: '"{{statementName}}" is locked with a password. Upload a copy without the password',
  },
  'parsing.damaged': {
    title: 'Statement file is damaged',
    message: "The statement file is damaged and can't be read. Download it again from your bank",
  },
  'parsing.damaged.named': {
    title: 'Statement file is damaged',
    message: '"{{statementName}}" is damaged and can\'t be read. Download it again from your bank',
  },
  'parsing.unreadable': {
    title: "Statement file can't be read here",
    message:
      "The statement file can't be read here. Open it in another PDF viewer, such as Firefox, print it to a new PDF and upload that",
  },
  'parsing.unreadable.named': {
    title: "Statement file can't be read here",
    message:
      '"{{statementName}}" can\'t be read here. Open it in another PDF viewer, such as Firefox, print it to a new PDF and upload that',
  },
  'import.failed': { title: 'Import failed', message: 'Import failed with an error' },
  'backup.failed': {
    title: 'Backup failed',
    message: 'The scheduled backup of "{{workspace}}" failed. Open the backup settings to see why',
  },
  'import.failed.named': {
    title: 'Import failed',
    message: 'Import of statement "{{statementName}}" failed',
  },
  'transactions.uncategorized': {
    title: 'Uncategorized transactions',
    message: '{{count}} transactions need categorization',
  },
  'receipt.uncategorized': {
    title: 'Uncategorized receipt',
    message: 'A receipt without category was found',
  },
  'receipt.uncategorized.named': {
    title: 'Uncategorized receipt',
    message: 'Receipt "{{receiptName}}" has no category',
  },
  'payable.marked_paid': {
    title: 'Payable marked as paid',
    message: '{{vendor}} was marked as paid',
  },
  'payable.overdue': {
    title: 'Payable overdue',
    message: '{{amount}} to {{vendor}} was due {{dueDate}}',
  },
  'payable.due_soon': {
    title: 'Payable due soon',
    message: '{{amount}} to {{vendor}} is due {{dueDate}}',
  },
  'budget.exceeded': {
    title: 'Budget exceeded',
    message:
      'Budget "{{budgetName}}" is over its limit for {{period}}: {{spent}} spent of its {{limit}} limit ({{percentUsed}}%)',
  },
  'budget.exceeded.past': {
    title: 'Budget was exceeded',
    message: 'Budget "{{budgetName}}" went over its limit for {{period}}',
  },
  'budget.warning': {
    title: 'Budget warning',
    message:
      'Budget "{{budgetName}}" has reached {{percentUsed}}% of its limit for {{period}}: {{spent}} spent of its {{limit}} limit',
  },
  'budget.exceeded.carried_in': {
    title: 'Budget exceeded',
    message:
      'Budget "{{budgetName}}" is over for {{period}}: {{spent}} spent of {{available}} available, {{percentUsed}}% ({{limit}} limit + {{carried}} carried over from earlier periods)',
  },
  'budget.exceeded.overspent_in': {
    title: 'Budget exceeded',
    message:
      'Budget "{{budgetName}}" is over for {{period}}: {{spent}} spent of {{available}} available, {{percentUsed}}% ({{limit}} limit − {{carried}} overspent in earlier periods)',
  },
  'budget.exceeded.nothing_left': {
    title: 'Budget exceeded',
    message:
      'Budget "{{budgetName}}" had nothing left to spend for {{period}}: {{carried}} overspent in earlier periods was carried in and used up its {{limit}} limit. Spent: {{spent}}',
  },
  'budget.warning.carried_in': {
    title: 'Budget warning',
    message:
      'Budget "{{budgetName}}" has reached {{percentUsed}}% of what it has for {{period}}: {{spent}} spent of {{available}} available ({{limit}} limit + {{carried}} carried over from earlier periods)',
  },
  'budget.warning.overspent_in': {
    title: 'Budget warning',
    message:
      'Budget "{{budgetName}}" has reached {{percentUsed}}% of what it has for {{period}}: {{spent}} spent of {{available}} available ({{limit}} limit − {{carried}} overspent in earlier periods)',
  },
  'goal.behind': {
    title: '“{{goal}}” will miss its date at this pace',
    message:
      'Set aside a month: {{pace}}, needed: {{required}}. Forecast: {{forecast}}. Target date: {{dueDate}}.{{note}}',
  },
  'goal.stalled': {
    title: '“{{goal}}” is not growing',
    message:
      'Savings have not grown over the last complete months ({{months}}). Needed a month: {{required}}. Target date: {{dueDate}}.{{note}}',
  },
  'goal.not_feasible': {
    title: '“{{goal}}” cannot realistically make its date',
    message:
      'Needed a month: {{required}}, free after budgets: {{free}}. Target date: {{dueDate}}. You can move the date or lower the target.{{note}}',
  },
  'goal.overdue': {
    title: '“{{goal}}” is past its date',
    message: 'The date was {{dueDate}}. Left to save: {{remaining}}.',
  },
  'monthly.recap': {
    title: '{{month}}: your month in review',
    message:
      'Income {{income}}, spending {{spent}}, net {{net}}. Most changed: {{changes}}. Rows still waiting in Review: {{waiting}}.',
  },
  'monthly.recap.plain': {
    title: '{{month}}: your month in review',
    message:
      'Income {{income}}, spending {{spent}}, net {{net}}. Rows still waiting in Review: {{waiting}}.',
  },
  'subscription.detected': {
    title: 'Subscriptions detected',
    message: 'Found recurring payments: {{vendors}}',
  },
  'subscription.upcoming': {
    title: 'Upcoming subscription charges',
    message: '{{charges}} are due soon',
  },
  'subscription.upcoming.one': {
    title: 'Upcoming subscription charge',
    message: '{{charges}} is due soon',
  },
  'tax.threshold.warning': {
    title: 'Tax registration threshold',
    message:
      'Turnover has reached {{percentUsed}}% of the {{threshold}} {{currency}} registration threshold',
  },
  'tax.threshold.reached': {
    title: 'Registration threshold reached',
    message: 'Turnover has reached the {{threshold}} {{currency}} registration threshold',
  },
  'tax.deadline.vat': {
    title: '{{period}} VAT return due soon',
    message: '{{period}} VAT return ({{range}}) is due {{dueDate}}.',
  },
  'tax.deadline.vat.overdue': {
    title: '{{period}} VAT return overdue',
    message: "Was due {{dueDate}} and isn't filed.",
  },
  'tax.deadline.income': {
    title: 'Income tax return due soon',
    message: '{{returnName}} for {{taxYear}} is due on {{dueDate}}',
  },
  'tax.rates.official': {
    title: 'Official VAT rates differ from yours',
    message: 'Official VAT rates for {{country}} differ from yours. Review them in tax settings.',
  },
};

const kk: TranslationMap = {
  'rule.matched': {
    title: '«{{rule}}» ережесі іске қосылды',
    message: '{{payee}}, {{amount}}, шот {{account}}',
  },
  'rule.matched.no_account': {
    title: '«{{rule}}» ережесі іске қосылды',
    message: '{{payee}}, {{amount}}',
  },
  'rule.matched.more': {
    title: '«{{rule}}» ережесі іске қосылды',
    message: 'Тағы жаңа жолдар: {{count}}',
  },
  'subscription.price_changed': {
    title: 'Жазылым бағасы өзгерді',
    message:
      '{{vendor}}: {{previous}} → {{current}} {{currency}} (бір төлемде {{delta}}, жылына {{yearly}})',
  },
  'review.waiting': {
    title: 'Қарауды күтуде',
    message: '{{count}} элемент қарау кіріс жәшігінде күтіп тұр',
  },
  'note.mentioned': {
    title: 'Сізді жазбада атап өтті',
    message: '{{actorName}} сізді атап өтті: {{excerpt}}',
  },
  'statement.uploaded': {
    title: 'Үзінді жүктелді',
    message: '{{actorName}} "{{statementName}}" үзіндісін жүктеді',
  },
  'import.committed': {
    title: 'Импорт аяқталды',
    message: '{{actorName}} импортты аяқтады. Қосылған транзакциялар: {{transactionCount}}',
  },
  'category.created': {
    title: 'Санат жасалды',
    message: '{{actorName}} "{{categoryName}}" санатын жасады',
  },
  'category.updated': {
    title: 'Санат өзгертілді',
    message: '{{actorName}} "{{categoryName}}" санатын өзгертті',
  },
  'category.deleted': {
    title: 'Санат жойылды',
    message: '{{actorName}} "{{categoryName}}" санатын жойды',
  },
  'member.invited': {
    title: 'Жаңа қатысушы шақырылды',
    message: '{{actorName}} {{invitedEmail}} шақырды',
  },
  'member.joined': { title: 'Қатысушы қосылды', message: '{{memberName}} workspace-ке қосылды' },
  'data.deleted': { title: 'Деректер жойылды', message: '{{actorName}} {{count}} жазбаны жойды' },
  'workspace.updated': {
    title: 'Workspace параметрлері өзгертілді',
    message: '{{actorName}} workspace параметрлерін жаңартты',
  },
  'parsing.error': { title: 'Үзінді өңдеу қатесі', message: 'Үзіндіні өңдеу мүмкін болмады' },
  'parsing.error.named': {
    title: 'Үзінді өңдеу қатесі',
    message: '"{{statementName}}" үзіндісін өңдеу мүмкін болмады',
  },
  'parsing.locked': {
    title: 'Үзінді құпиясөзбен қорғалған',
    message: 'Үзінді файлы құпиясөзбен қорғалған. Құпиясөзсіз көшірмесін жүктеңіз',
  },
  'parsing.locked.named': {
    title: 'Үзінді құпиясөзбен қорғалған',
    message: '"{{statementName}}" файлы құпиясөзбен қорғалған. Құпиясөзсіз көшірмесін жүктеңіз',
  },
  'parsing.damaged': {
    title: 'Үзінді файлы бүлінген',
    message: 'Үзінді файлы бүлінген, оны оқу мүмкін емес. Оны банктен қайта жүктеп алыңыз',
  },
  'parsing.damaged.named': {
    title: 'Үзінді файлы бүлінген',
    message:
      '"{{statementName}}" файлы бүлінген, оны оқу мүмкін емес. Оны банктен қайта жүктеп алыңыз',
  },
  'parsing.unreadable': {
    title: 'Үзінді файлы мұнда оқылмайды',
    message:
      'Үзінді файлын мұнда оқу мүмкін емес. Оны басқа PDF бағдарламасында (мысалы, Firefox) ашып, жаңа PDF ретінде басып шығарыңыз да, соны жүктеңіз',
  },
  'parsing.unreadable.named': {
    title: 'Үзінді файлы мұнда оқылмайды',
    message:
      '"{{statementName}}" файлын мұнда оқу мүмкін емес. Оны басқа PDF бағдарламасында (мысалы, Firefox) ашып, жаңа PDF ретінде басып шығарыңыз да, соны жүктеңіз',
  },
  'import.failed': { title: 'Импорт қатесі', message: 'Импорт қатемен аяқталды' },
  'backup.failed': {
    title: 'Сақтық көшірме жасалмады',
    message:
      '«{{workspace}}» жоспарлы сақтық көшірмесі жасалмады. Себебін көру үшін сақтық көшірме баптауларын ашыңыз',
  },
  'import.failed.named': {
    title: 'Импорт қатесі',
    message: '"{{statementName}}" үзіндісінің импорты сәтсіз аяқталды',
  },
  'transactions.uncategorized': {
    title: 'Санатсыз транзакциялар',
    message: '{{count}} транзакция санат таңдауды қажет етеді',
  },
  'receipt.uncategorized': { title: 'Санатсыз чек', message: 'Санатсыз чек табылды' },
  'receipt.uncategorized.named': {
    title: 'Санатсыз чек',
    message: '"{{receiptName}}" чегінде санат жоқ',
  },
  'payable.marked_paid': { title: 'Төлем жасалды', message: '{{vendor}} төленді деп белгіленді' },
  'payable.overdue': {
    title: 'Төлем мерзімі өтті',
    message: '{{vendor}}: {{amount}}, төлем мерзімі {{dueDate}} болатын',
  },
  'payable.due_soon': {
    title: 'Төлем мерзімі жақындады',
    message: '{{vendor}}: {{amount}}, төлем мерзімі {{dueDate}}',
  },
  'budget.exceeded': {
    title: 'Бюджет асып кетті',
    message:
      '"{{budgetName}}" бюджеті {{period}} үшін лимиттен асты: {{limit}} ішінен {{spent}} жұмсалды ({{percentUsed}}%)',
  },
  'budget.exceeded.past': {
    title: 'Бюджет асып кетті',
    message: '"{{budgetName}}" бюджеті {{period}} кезеңінде лимиттен асты',
  },
  'budget.warning': {
    title: 'Бюджет ескертуі',
    message:
      '"{{budgetName}}" бюджеті {{period}} үшін лимиттің {{percentUsed}}%-ына жетті: {{limit}} ішінен {{spent}} жұмсалды',
  },
  'budget.exceeded.carried_in': {
    title: 'Бюджет асып кетті',
    message:
      '"{{budgetName}}" бюджеті {{period}} үшін асып кетті: қолжетімді {{available}} ішінен {{spent}} жұмсалды, {{percentUsed}}% ({{limit}} лимит + алдыңғы кезеңдерден көшірілген {{carried}})',
  },
  'budget.exceeded.overspent_in': {
    title: 'Бюджет асып кетті',
    message:
      '"{{budgetName}}" бюджеті {{period}} үшін асып кетті: қолжетімді {{available}} ішінен {{spent}} жұмсалды, {{percentUsed}}% ({{limit}} лимит − алдыңғы кезеңдердегі {{carried}} артық жұмсалым)',
  },
  'budget.exceeded.nothing_left': {
    title: 'Бюджет асып кетті',
    message:
      '"{{budgetName}}" бюджетінде {{period}} үшін ештеңе қалмады: алдыңғы кезеңдердегі {{carried}} артық жұмсалым көшіріліп, {{limit}} лимитті толық жапты. Жұмсалды: {{spent}}',
  },
  'budget.warning.carried_in': {
    title: 'Бюджет ескертуі',
    message:
      '"{{budgetName}}" бюджеті {{period}} үшін қолжетімді соманың {{percentUsed}}%-ына жетті: қолжетімді {{available}} ішінен {{spent}} жұмсалды ({{limit}} лимит + алдыңғы кезеңдерден көшірілген {{carried}})',
  },
  'budget.warning.overspent_in': {
    title: 'Бюджет ескертуі',
    message:
      '"{{budgetName}}" бюджеті {{period}} үшін қолжетімді соманың {{percentUsed}}%-ына жетті: қолжетімді {{available}} ішінен {{spent}} жұмсалды ({{limit}} лимит − алдыңғы кезеңдердегі {{carried}} артық жұмсалым)',
  },
  'goal.behind': {
    title: '«{{goal}}»: бұл қарқынмен мерзімге үлгермейді',
    message:
      'Айына жиналады: {{pace}}, қажет: {{required}}. Болжам: {{forecast}}. Мерзімі: {{dueDate}}.{{note}}',
  },
  'goal.stalled': {
    title: '«{{goal}}» өспей тұр',
    message:
      'Соңғы толық айларда ({{months}}) жинақ өспеді. Айына қажет: {{required}}. Мерзімі: {{dueDate}}.{{note}}',
  },
  'goal.not_feasible': {
    title: '«{{goal}}»: мерзімі шынайы емес',
    message:
      'Айына қажет: {{required}}, бюджеттерден кейін бос: {{free}}. Мерзімі: {{dueDate}}. Мерзімді жылжытуға немесе мақсат сомасын азайтуға болады.{{note}}',
  },
  'goal.overdue': {
    title: '«{{goal}}»: мерзімі өтті',
    message: 'Мерзімі болған күн: {{dueDate}}. Жинау керек: {{remaining}}.',
  },
  'monthly.recap': {
    title: '{{month}}: айдың қорытындысы',
    message:
      'Кіріс {{income}}, шығыс {{spent}}, нәтиже {{net}}. Ең көп өзгергені: {{changes}}. Review-де күтіп тұрған жолдар: {{waiting}}.',
  },
  'monthly.recap.plain': {
    title: '{{month}}: айдың қорытындысы',
    message:
      'Кіріс {{income}}, шығыс {{spent}}, нәтиже {{net}}. Review-де күтіп тұрған жолдар: {{waiting}}.',
  },
  'subscription.detected': {
    title: 'Жазылымдар анықталды',
    message: 'Тұрақты төлемдер табылды: {{vendors}}',
  },
  'subscription.upcoming': {
    title: 'Алдағы төлемдер',
    message: 'Жақында төленеді: {{charges}}',
  },
  'subscription.upcoming.one': {
    title: 'Алдағы төлем',
    message: 'Жақында төленеді: {{charges}}',
  },
  'tax.threshold.warning': {
    title: 'Салықтық тіркеу шегі',
    message: 'Айналым тіркеу шегінің {{percentUsed}}% жетті ({{threshold}} {{currency}})',
  },
  'tax.threshold.reached': {
    title: 'Тіркеу шегіне жетті',
    message: 'Айналым {{threshold}} {{currency}} тіркеу шегіне жетті',
  },
  'tax.deadline.vat': {
    title: 'ҚҰН декларациясының мерзімі жақындады ({{period}})',
    message: 'ҚҰН декларациясы ({{period}}, {{range}}) {{dueDate}} дейін тапсырылуы керек.',
  },
  'tax.deadline.vat.overdue': {
    title: 'ҚҰН декларациясының мерзімі өтті ({{period}})',
    message: 'Мерзімі {{dueDate}} болатын, декларация тапсырылмаған.',
  },
  'tax.deadline.income': {
    title: 'Табыс салығы декларациясының мерзімі жақындады',
    message: '{{returnName}} ({{taxYear}}) тапсыру мерзімі — {{dueDate}}',
  },
  'tax.rates.official': {
    title: 'Ресми ҚҰН мөлшерлемелері сіздікінен өзгеше',
    message:
      'Ресми ҚҰН мөлшерлемелері ({{country}}) сіздікінен өзгеше. Оларды салық баптауларынан тексеріңіз.',
  },
};

const de: TranslationMap = {
  'rule.matched': {
    title: 'Regel „{{rule}}“ hat gegriffen',
    message: '{{payee}}, {{amount}}, Konto {{account}}',
  },
  'rule.matched.no_account': {
    title: 'Regel „{{rule}}“ hat gegriffen',
    message: '{{payee}}, {{amount}}',
  },
  'rule.matched.more': {
    title: 'Regel „{{rule}}“ hat gegriffen',
    message: 'Weitere neue Zeilen: {{count}}',
  },
  'subscription.price_changed': {
    title: 'Abo-Preis geändert',
    message:
      '{{vendor}}: {{previous}} → {{current}} {{currency}} ({{delta}} pro Abbuchung, {{yearly}} im Jahr)',
  },
  'review.waiting': {
    title: 'Zur Durchsicht wartend',
    message: '{{count}} Einträge warten im Prüf-Posteingang',
  },
  'note.mentioned': {
    title: 'Sie wurden in einer Notiz erwähnt',
    message: '{{actorName}} hat Sie erwähnt: {{excerpt}}',
  },
  'statement.uploaded': {
    title: 'Kontoauszug hochgeladen',
    message: '{{actorName}} hat den Kontoauszug "{{statementName}}" hochgeladen',
  },
  'import.committed': {
    title: 'Import abgeschlossen',
    message: 'Von {{actorName}} importierte Transaktionen: {{transactionCount}}',
  },
  'category.created': {
    title: 'Kategorie erstellt',
    message: '{{actorName}} hat die Kategorie "{{categoryName}}" erstellt',
  },
  'category.updated': {
    title: 'Kategorie aktualisiert',
    message: '{{actorName}} hat die Kategorie "{{categoryName}}" aktualisiert',
  },
  'category.deleted': {
    title: 'Kategorie gelöscht',
    message: '{{actorName}} hat die Kategorie "{{categoryName}}" gelöscht',
  },
  'member.invited': {
    title: 'Neues Mitglied eingeladen',
    message: '{{actorName}} hat {{invitedEmail}} eingeladen',
  },
  'member.joined': {
    title: 'Mitglied beigetreten',
    message: '{{memberName}} ist dem Workspace beigetreten',
  },
  'data.deleted': {
    title: 'Daten gelöscht',
    message: '{{actorName}} hat {{count}} Einträge gelöscht',
  },
  'workspace.updated': {
    title: 'Workspace-Einstellungen aktualisiert',
    message: '{{actorName}} hat die Workspace-Einstellungen aktualisiert',
  },
  'parsing.error': {
    title: 'Fehler beim Parsen des Kontoauszugs',
    message: 'Der Kontoauszug konnte nicht verarbeitet werden',
  },
  'parsing.error.named': {
    title: 'Fehler beim Parsen des Kontoauszugs',
    message: 'Der Kontoauszug "{{statementName}}" konnte nicht verarbeitet werden',
  },
  'parsing.locked': {
    title: 'Kontoauszug mit Passwort geschützt',
    message:
      'Die Kontoauszugsdatei ist mit einem Passwort geschützt. Laden Sie eine Kopie ohne Passwort hoch',
  },
  'parsing.locked.named': {
    title: 'Kontoauszug mit Passwort geschützt',
    message:
      'Die Datei "{{statementName}}" ist mit einem Passwort geschützt. Laden Sie eine Kopie ohne Passwort hoch',
  },
  'parsing.damaged': {
    title: 'Kontoauszugsdatei beschädigt',
    message:
      'Die Datei des Kontoauszugs ist beschädigt und kann nicht gelesen werden. Laden Sie sie erneut bei Ihrer Bank herunter',
  },
  'parsing.damaged.named': {
    title: 'Kontoauszugsdatei beschädigt',
    message:
      'Die Datei "{{statementName}}" ist beschädigt und kann nicht gelesen werden. Laden Sie sie erneut bei Ihrer Bank herunter',
  },
  'parsing.unreadable': {
    title: 'Kontoauszugsdatei hier nicht lesbar',
    message:
      'Die Kontoauszugsdatei kann hier nicht gelesen werden. Öffnen Sie sie in einem anderen PDF-Programm, etwa Firefox, drucken Sie sie als neue PDF und laden Sie diese hoch',
  },
  'parsing.unreadable.named': {
    title: 'Kontoauszugsdatei hier nicht lesbar',
    message:
      'Die Datei "{{statementName}}" kann hier nicht gelesen werden. Öffnen Sie sie in einem anderen PDF-Programm, etwa Firefox, drucken Sie sie als neue PDF und laden Sie diese hoch',
  },
  'import.failed': { title: 'Import fehlgeschlagen', message: 'Der Import ist fehlgeschlagen' },
  'backup.failed': {
    title: 'Sicherung fehlgeschlagen',
    message:
      'Die geplante Sicherung von „{{workspace}}“ ist fehlgeschlagen. Öffnen Sie die Sicherungseinstellungen, um den Grund zu sehen',
  },
  'import.failed.named': {
    title: 'Import fehlgeschlagen',
    message: 'Der Import des Kontoauszugs "{{statementName}}" ist fehlgeschlagen',
  },
  'transactions.uncategorized': {
    title: 'Unkategorisierte Transaktionen',
    message: '{{count}} Transaktionen müssen kategorisiert werden',
  },
  'receipt.uncategorized': {
    title: 'Unkategorisierter Beleg',
    message: 'Ein Beleg ohne Kategorie wurde gefunden',
  },
  'receipt.uncategorized.named': {
    title: 'Unkategorisierter Beleg',
    message: 'Der Beleg "{{receiptName}}" hat keine Kategorie',
  },
  'payable.marked_paid': {
    title: 'Zahlung als bezahlt markiert',
    message: '{{vendor}} wurde als bezahlt markiert',
  },
  'payable.overdue': {
    title: 'Zahlung überfällig',
    message: '{{amount}} an {{vendor}} waren am {{dueDate}} fällig',
  },
  'payable.due_soon': {
    title: 'Zahlung bald fällig',
    message: '{{amount}} an {{vendor}} sind am {{dueDate}} fällig',
  },
  'budget.exceeded': {
    title: 'Budget überschritten',
    message:
      'Budget "{{budgetName}}" hat sein Limit für {{period}} überschritten: {{spent}} von {{limit}} ausgegeben ({{percentUsed}}%)',
  },
  'budget.exceeded.past': {
    title: 'Budget wurde überschritten',
    message: 'Budget "{{budgetName}}" hat sein Limit für {{period}} überschritten',
  },
  'budget.warning': {
    title: 'Budget-Warnung',
    message:
      'Budget "{{budgetName}}" hat {{percentUsed}}% seines Limits für {{period}} erreicht: {{spent}} von {{limit}} ausgegeben',
  },
  'budget.exceeded.carried_in': {
    title: 'Budget überschritten',
    message:
      'Budget "{{budgetName}}" ist für {{period}} überschritten: {{spent}} von {{available}} verfügbar ausgegeben, {{percentUsed}}% (Limit {{limit}} + {{carried}} aus früheren Zeiträumen übertragen)',
  },
  'budget.exceeded.overspent_in': {
    title: 'Budget überschritten',
    message:
      'Budget "{{budgetName}}" ist für {{period}} überschritten: {{spent}} von {{available}} verfügbar ausgegeben, {{percentUsed}}% (Limit {{limit}} − {{carried}} Mehrausgaben früherer Zeiträume)',
  },
  'budget.exceeded.nothing_left': {
    title: 'Budget überschritten',
    message:
      'Budget "{{budgetName}}" hatte für {{period}} nichts mehr übrig: {{carried}} Mehrausgaben früherer Zeiträume wurden übertragen und haben das Limit von {{limit}} aufgebraucht. Ausgegeben: {{spent}}',
  },
  'budget.warning.carried_in': {
    title: 'Budget-Warnung',
    message:
      'Budget "{{budgetName}}" hat {{percentUsed}}% des Verfügbaren für {{period}} erreicht: {{spent}} von {{available}} verfügbar ausgegeben (Limit {{limit}} + {{carried}} aus früheren Zeiträumen übertragen)',
  },
  'budget.warning.overspent_in': {
    title: 'Budget-Warnung',
    message:
      'Budget "{{budgetName}}" hat {{percentUsed}}% des Verfügbaren für {{period}} erreicht: {{spent}} von {{available}} verfügbar ausgegeben (Limit {{limit}} − {{carried}} Mehrausgaben früherer Zeiträume)',
  },
  'goal.behind': {
    title: '„{{goal}}“ verfehlt in diesem Tempo den Termin',
    message:
      'Monatlich zurückgelegt: {{pace}}, nötig: {{required}}. Prognose: {{forecast}}. Zieldatum: {{dueDate}}.{{note}}',
  },
  'goal.stalled': {
    title: '„{{goal}}“ wächst nicht',
    message:
      'In den letzten vollen Monaten ({{months}}) ist das Ersparte nicht gewachsen. Monatlich nötig: {{required}}. Zieldatum: {{dueDate}}.{{note}}',
  },
  'goal.not_feasible': {
    title: '„{{goal}}“: Der Termin ist nicht realistisch',
    message:
      'Monatlich nötig: {{required}}, frei nach Budgets: {{free}}. Zieldatum: {{dueDate}}. Sie können den Termin verschieben oder den Zielbetrag senken.{{note}}',
  },
  'goal.overdue': {
    title: '„{{goal}}“: Der Termin ist vorbei',
    message: 'Der Termin war am {{dueDate}}. Noch zu sparen: {{remaining}}.',
  },
  'monthly.recap': {
    title: '{{month}}: Ihr Monat im Rückblick',
    message:
      'Einnahmen {{income}}, Ausgaben {{spent}}, Saldo {{net}}. Am stärksten verändert: {{changes}}. Zeilen, die in Review noch warten: {{waiting}}.',
  },
  'monthly.recap.plain': {
    title: '{{month}}: Ihr Monat im Rückblick',
    message:
      'Einnahmen {{income}}, Ausgaben {{spent}}, Saldo {{net}}. Zeilen, die in Review noch warten: {{waiting}}.',
  },
  'subscription.detected': {
    title: 'Abonnements erkannt',
    message: 'Wiederkehrende Zahlungen gefunden: {{vendors}}',
  },
  'subscription.upcoming': {
    title: 'Anstehende Abonnement-Abbuchungen',
    message: '{{charges}} werden bald abgebucht',
  },
  'subscription.upcoming.one': {
    title: 'Anstehende Abonnement-Abbuchung',
    message: '{{charges}} wird bald abgebucht',
  },
  'tax.threshold.warning': {
    title: 'Registrierungsgrenze',
    message:
      'Der Umsatz hat {{percentUsed}}% der Registrierungsgrenze von {{threshold}} {{currency}} erreicht',
  },
  'tax.threshold.reached': {
    title: 'Registrierungsgrenze erreicht',
    message: 'Der Umsatz hat die Registrierungsgrenze von {{threshold}} {{currency}} erreicht',
  },
  'tax.deadline.vat': {
    title: 'USt-Voranmeldung {{period}} bald fällig',
    message: 'USt-Voranmeldung {{period}} ({{range}}) ist am {{dueDate}} fällig.',
  },
  'tax.deadline.vat.overdue': {
    title: 'USt-Voranmeldung {{period}} überfällig',
    message: 'War am {{dueDate}} fällig und ist nicht eingereicht.',
  },
  'tax.deadline.income': {
    title: 'Einkommensteuererklärung bald fällig',
    message: '{{returnName}} für {{taxYear}} ist am {{dueDate}} fällig',
  },
  'tax.rates.official': {
    title: 'Amtliche USt-Sätze weichen ab',
    message:
      'Die amtlichen USt-Sätze für {{country}} weichen von Ihren ab. Prüfen Sie sie in den Steuereinstellungen.',
  },
};

const fr: TranslationMap = {
  'rule.matched': {
    title: 'La règle « {{rule}} » s’est appliquée',
    message: '{{payee}}, {{amount}}, compte {{account}}',
  },
  'rule.matched.no_account': {
    title: 'La règle « {{rule}} » s’est appliquée',
    message: '{{payee}}, {{amount}}',
  },
  'rule.matched.more': {
    title: 'La règle « {{rule}} » s’est appliquée',
    message: 'Autres nouvelles lignes : {{count}}',
  },
  'subscription.price_changed': {
    title: 'Prix d’abonnement modifié',
    message:
      '{{vendor}} : {{previous}} → {{current}} {{currency}} ({{delta}} par prélèvement, {{yearly}} par an)',
  },
  'review.waiting': {
    title: 'En attente de revue',
    message: '{{count}} éléments attendent dans la boîte de revue',
  },
  'note.mentioned': {
    title: 'Vous avez été mentionné dans une note',
    message: '{{actorName}} vous a mentionné : {{excerpt}}',
  },
  'statement.uploaded': {
    title: 'Relevé importé',
    message: '{{actorName}} a importé le relevé "{{statementName}}"',
  },
  'import.committed': {
    title: 'Import terminé',
    message: 'Transactions importées par {{actorName}} : {{transactionCount}}',
  },
  'category.created': {
    title: 'Catégorie créée',
    message: '{{actorName}} a créé la catégorie "{{categoryName}}"',
  },
  'category.updated': {
    title: 'Catégorie modifiée',
    message: '{{actorName}} a modifié la catégorie "{{categoryName}}"',
  },
  'category.deleted': {
    title: 'Catégorie supprimée',
    message: '{{actorName}} a supprimé la catégorie "{{categoryName}}"',
  },
  'member.invited': {
    title: 'Nouveau membre invité',
    message: '{{actorName}} a invité {{invitedEmail}}',
  },
  'member.joined': { title: 'Membre rejoint', message: '{{memberName}} a rejoint le workspace' },
  'data.deleted': {
    title: 'Données supprimées',
    message: '{{actorName}} a supprimé {{count}} enregistrements',
  },
  'workspace.updated': {
    title: 'Paramètres du workspace mis à jour',
    message: '{{actorName}} a mis à jour les paramètres du workspace',
  },
  'parsing.error': {
    title: "Erreur d'analyse du relevé",
    message: 'Impossible de traiter le relevé',
  },
  'parsing.error.named': {
    title: "Erreur d'analyse du relevé",
    message: 'Impossible de traiter le relevé "{{statementName}}"',
  },
  'parsing.locked': {
    title: 'Relevé protégé par mot de passe',
    message:
      'Le fichier du relevé est protégé par un mot de passe. Importez une copie sans mot de passe',
  },
  'parsing.locked.named': {
    title: 'Relevé protégé par mot de passe',
    message:
      'Le fichier "{{statementName}}" est protégé par un mot de passe. Importez une copie sans mot de passe',
  },
  'parsing.damaged': {
    title: 'Fichier du relevé endommagé',
    message:
      'Le fichier du relevé est endommagé et illisible. Téléchargez-le à nouveau depuis votre banque',
  },
  'parsing.damaged.named': {
    title: 'Fichier du relevé endommagé',
    message:
      'Le fichier "{{statementName}}" est endommagé et illisible. Téléchargez-le à nouveau depuis votre banque',
  },
  'parsing.unreadable': {
    title: 'Fichier du relevé illisible ici',
    message:
      'Le fichier du relevé ne peut pas être lu ici. Ouvrez-le dans un autre lecteur PDF, comme Firefox, imprimez-le dans un nouveau PDF et importez celui-ci',
  },
  'parsing.unreadable.named': {
    title: 'Fichier du relevé illisible ici',
    message:
      'Le fichier "{{statementName}}" ne peut pas être lu ici. Ouvrez-le dans un autre lecteur PDF, comme Firefox, imprimez-le dans un nouveau PDF et importez celui-ci',
  },
  'import.failed': { title: "Échec de l'import", message: "L'import a échoué" },
  'backup.failed': {
    title: 'Échec de la sauvegarde',
    message:
      'La sauvegarde planifiée de « {{workspace}} » a échoué. Ouvrez les réglages de sauvegarde pour en voir la raison',
  },
  'import.failed.named': {
    title: "Échec de l'import",
    message: 'L\'import du relevé "{{statementName}}" a échoué',
  },
  'transactions.uncategorized': {
    title: 'Transactions non catégorisées',
    message: '{{count}} transactions nécessitent une catégorisation',
  },
  'receipt.uncategorized': {
    title: 'Reçu non catégorisé',
    message: 'Un reçu sans catégorie a été trouvé',
  },
  'receipt.uncategorized.named': {
    title: 'Reçu non catégorisé',
    message: 'Le reçu "{{receiptName}}" n\'a pas de catégorie',
  },
  'payable.marked_paid': {
    title: 'Paiement marqué comme payé',
    message: '{{vendor}} a été marqué comme payé',
  },
  'payable.overdue': {
    title: 'Paiement en retard',
    message: '{{amount}} à {{vendor}} était dû le {{dueDate}}',
  },
  'payable.due_soon': {
    title: 'Paiement bientôt dû',
    message: '{{amount}} à {{vendor}} est dû le {{dueDate}}',
  },
  'budget.exceeded': {
    title: 'Budget dépassé',
    message:
      'Le budget "{{budgetName}}" a dépassé sa limite pour {{period}} : {{spent}} dépensés sur {{limit}} ({{percentUsed}}%)',
  },
  'budget.exceeded.past': {
    title: 'Budget dépassé',
    message: 'Le budget "{{budgetName}}" a dépassé sa limite pour {{period}}',
  },
  'budget.warning': {
    title: 'Alerte budget',
    message:
      'Le budget "{{budgetName}}" a atteint {{percentUsed}}% de sa limite pour {{period}} : {{spent}} dépensés sur {{limit}}',
  },
  'budget.exceeded.carried_in': {
    title: 'Budget dépassé',
    message:
      'Le budget "{{budgetName}}" est dépassé pour {{period}} : {{spent}} dépensés sur {{available}} disponibles, {{percentUsed}}% (limite de {{limit}} + {{carried}} reportés des périodes précédentes)',
  },
  'budget.exceeded.overspent_in': {
    title: 'Budget dépassé',
    message:
      'Le budget "{{budgetName}}" est dépassé pour {{period}} : {{spent}} dépensés sur {{available}} disponibles, {{percentUsed}}% (limite de {{limit}} − {{carried}} de dépassement des périodes précédentes)',
  },
  'budget.exceeded.nothing_left': {
    title: 'Budget dépassé',
    message:
      'Le budget "{{budgetName}}" n\'avait plus rien à dépenser pour {{period}} : {{carried}} de dépassement des périodes précédentes ont été reportés et ont absorbé sa limite de {{limit}}. Dépensé : {{spent}}',
  },
  'budget.warning.carried_in': {
    title: 'Alerte budget',
    message:
      'Le budget "{{budgetName}}" a atteint {{percentUsed}}% de son disponible pour {{period}} : {{spent}} dépensés sur {{available}} disponibles (limite de {{limit}} + {{carried}} reportés des périodes précédentes)',
  },
  'budget.warning.overspent_in': {
    title: 'Alerte budget',
    message:
      'Le budget "{{budgetName}}" a atteint {{percentUsed}}% de son disponible pour {{period}} : {{spent}} dépensés sur {{available}} disponibles (limite de {{limit}} − {{carried}} de dépassement des périodes précédentes)',
  },
  'goal.behind': {
    title: '« {{goal}} » manquera sa date à ce rythme',
    message:
      'Mis de côté par mois : {{pace}}, nécessaire : {{required}}. Prévision : {{forecast}}. Date cible : {{dueDate}}.{{note}}',
  },
  'goal.stalled': {
    title: '« {{goal}} » ne progresse pas',
    message:
      'L’épargne n’a pas augmenté sur les derniers mois complets ({{months}}). Nécessaire par mois : {{required}}. Date cible : {{dueDate}}.{{note}}',
  },
  'goal.not_feasible': {
    title: '« {{goal}} » : la date n’est pas réaliste',
    message:
      'Nécessaire par mois : {{required}}, disponible après les budgets : {{free}}. Date cible : {{dueDate}}. Vous pouvez repousser la date ou réduire le montant.{{note}}',
  },
  'goal.overdue': {
    title: '« {{goal}} » : la date est passée',
    message: 'La date était le {{dueDate}}. Reste à épargner : {{remaining}}.',
  },
  'monthly.recap': {
    title: '{{month}}: votre mois en bref',
    message:
      'Revenus {{income}}, dépenses {{spent}}, solde {{net}}. Plus fortes variations: {{changes}}. Lignes encore en attente dans Review: {{waiting}}.',
  },
  'monthly.recap.plain': {
    title: '{{month}}: votre mois en bref',
    message:
      'Revenus {{income}}, dépenses {{spent}}, solde {{net}}. Lignes encore en attente dans Review: {{waiting}}.',
  },
  'subscription.detected': {
    title: 'Abonnements détectés',
    message: 'Paiements récurrents trouvés : {{vendors}}',
  },
  'subscription.upcoming': {
    title: 'Prélèvements à venir',
    message: 'Bientôt prélevés : {{charges}}',
  },
  'subscription.upcoming.one': {
    title: 'Prélèvement à venir',
    message: 'Bientôt prélevé : {{charges}}',
  },
  'tax.threshold.warning': {
    title: "Seuil d'immatriculation",
    message:
      "Le chiffre d'affaires a atteint {{percentUsed}}% du seuil de {{threshold}} {{currency}}",
  },
  'tax.threshold.reached': {
    title: "Seuil d'immatriculation atteint",
    message: "Le chiffre d'affaires a atteint le seuil de {{threshold}} {{currency}}",
  },
  'tax.deadline.vat': {
    title: 'Déclaration de TVA ({{period}}) bientôt due',
    message: 'La déclaration de TVA {{period}} ({{range}}) est due le {{dueDate}}.',
  },
  'tax.deadline.vat.overdue': {
    title: 'Déclaration de TVA ({{period}}) en retard',
    message: "Était due le {{dueDate}} et n'est pas déposée.",
  },
  'tax.deadline.income': {
    title: 'Déclaration de revenus bientôt due',
    message: '{{returnName}} pour {{taxYear}} est due le {{dueDate}}',
  },
  'tax.rates.official': {
    title: 'Les taux de TVA officiels diffèrent des vôtres',
    message:
      'Les taux de TVA officiels ({{country}}) diffèrent des vôtres. Vérifiez-les dans les paramètres fiscaux.',
  },
};

const es: TranslationMap = {
  'rule.matched': {
    title: 'Se aplicó la regla «{{rule}}»',
    message: '{{payee}}, {{amount}}, cuenta {{account}}',
  },
  'rule.matched.no_account': {
    title: 'Se aplicó la regla «{{rule}}»',
    message: '{{payee}}, {{amount}}',
  },
  'rule.matched.more': {
    title: 'Se aplicó la regla «{{rule}}»',
    message: 'Más filas nuevas: {{count}}',
  },
  'subscription.price_changed': {
    title: 'Cambio de precio de suscripción',
    message:
      '{{vendor}}: {{previous}} → {{current}} {{currency}} ({{delta}} por cargo, {{yearly}} al año)',
  },
  'review.waiting': {
    title: 'Pendientes de revisión',
    message: '{{count}} elementos esperan en la bandeja de revisión',
  },
  'note.mentioned': {
    title: 'Te mencionaron en una nota',
    message: '{{actorName}} te mencionó: {{excerpt}}',
  },
  'statement.uploaded': {
    title: 'Extracto subido',
    message: '{{actorName}} subió el extracto "{{statementName}}"',
  },
  'import.committed': {
    title: 'Importación completada',
    message: 'Transacciones importadas por {{actorName}}: {{transactionCount}}',
  },
  'category.created': {
    title: 'Categoría creada',
    message: '{{actorName}} creó la categoría "{{categoryName}}"',
  },
  'category.updated': {
    title: 'Categoría actualizada',
    message: '{{actorName}} actualizó la categoría "{{categoryName}}"',
  },
  'category.deleted': {
    title: 'Categoría eliminada',
    message: '{{actorName}} eliminó la categoría "{{categoryName}}"',
  },
  'member.invited': {
    title: 'Nuevo miembro invitado',
    message: '{{actorName}} invitó a {{invitedEmail}}',
  },
  'member.joined': { title: 'Miembro se unió', message: '{{memberName}} se unió al workspace' },
  'data.deleted': {
    title: 'Datos eliminados',
    message: '{{actorName}} eliminó {{count}} registros',
  },
  'workspace.updated': {
    title: 'Configuración del workspace actualizada',
    message: '{{actorName}} actualizó la configuración del workspace',
  },
  'parsing.error': {
    title: 'Error al analizar el extracto',
    message: 'No se pudo procesar el extracto',
  },
  'parsing.error.named': {
    title: 'Error al analizar el extracto',
    message: 'No se pudo procesar el extracto "{{statementName}}"',
  },
  'parsing.locked': {
    title: 'Extracto protegido con contraseña',
    message: 'El archivo del extracto está protegido con contraseña. Sube una copia sin contraseña',
  },
  'parsing.locked.named': {
    title: 'Extracto protegido con contraseña',
    message:
      'El archivo "{{statementName}}" está protegido con contraseña. Sube una copia sin contraseña',
  },
  'parsing.damaged': {
    title: 'Archivo del extracto dañado',
    message:
      'El archivo del extracto está dañado y no se puede leer. Descárgalo de nuevo desde tu banco',
  },
  'parsing.damaged.named': {
    title: 'Archivo del extracto dañado',
    message:
      'El archivo "{{statementName}}" está dañado y no se puede leer. Descárgalo de nuevo desde tu banco',
  },
  'parsing.unreadable': {
    title: 'El archivo del extracto no se puede leer aquí',
    message:
      'El archivo del extracto no se puede leer aquí. Ábrelo en otro visor de PDF, como Firefox, imprímelo como un PDF nuevo y sube ese',
  },
  'parsing.unreadable.named': {
    title: 'El archivo del extracto no se puede leer aquí',
    message:
      'El archivo "{{statementName}}" no se puede leer aquí. Ábrelo en otro visor de PDF, como Firefox, imprímelo como un PDF nuevo y sube ese',
  },
  'import.failed': { title: 'Importación fallida', message: 'La importación falló' },
  'backup.failed': {
    title: 'Copia de seguridad fallida',
    message:
      'La copia de seguridad programada de «{{workspace}}» falló. Abre los ajustes de copia de seguridad para ver el motivo',
  },
  'import.failed.named': {
    title: 'Importación fallida',
    message: 'La importación del extracto "{{statementName}}" falló',
  },
  'transactions.uncategorized': {
    title: 'Transacciones sin categoría',
    message: '{{count}} transacciones necesitan categorización',
  },
  'receipt.uncategorized': {
    title: 'Recibo sin categoría',
    message: 'Se encontró un recibo sin categoría',
  },
  'receipt.uncategorized.named': {
    title: 'Recibo sin categoría',
    message: 'El recibo "{{receiptName}}" no tiene categoría',
  },
  'payable.marked_paid': {
    title: 'Pago marcado como pagado',
    message: '{{vendor}} fue marcado como pagado',
  },
  'payable.overdue': {
    title: 'Pago vencido',
    message: '{{amount}} a {{vendor}} vencía el {{dueDate}}',
  },
  'payable.due_soon': {
    title: 'Pago próximo a vencer',
    message: '{{amount}} a {{vendor}} vence el {{dueDate}}',
  },
  'budget.exceeded': {
    title: 'Presupuesto excedido',
    message:
      'El presupuesto "{{budgetName}}" ha excedido su límite de {{period}}: {{spent}} gastados de {{limit}} ({{percentUsed}}%)',
  },
  'budget.exceeded.past': {
    title: 'Presupuesto excedido',
    message: 'El presupuesto "{{budgetName}}" superó su límite en {{period}}',
  },
  'budget.warning': {
    title: 'Alerta de presupuesto',
    message:
      'El presupuesto "{{budgetName}}" ha alcanzado el {{percentUsed}}% de su límite de {{period}}: {{spent}} gastados de {{limit}}',
  },
  'budget.exceeded.carried_in': {
    title: 'Presupuesto excedido',
    message:
      'El presupuesto "{{budgetName}}" se ha excedido en {{period}}: {{spent}} gastados de {{available}} disponibles, {{percentUsed}}% (límite de {{limit}} + {{carried}} arrastrados de periodos anteriores)',
  },
  'budget.exceeded.overspent_in': {
    title: 'Presupuesto excedido',
    message:
      'El presupuesto "{{budgetName}}" se ha excedido en {{period}}: {{spent}} gastados de {{available}} disponibles, {{percentUsed}}% (límite de {{limit}} − {{carried}} de exceso de periodos anteriores)',
  },
  'budget.exceeded.nothing_left': {
    title: 'Presupuesto excedido',
    message:
      'Al presupuesto "{{budgetName}}" no le quedaba nada para {{period}}: {{carried}} de exceso de periodos anteriores se arrastraron y agotaron su límite de {{limit}}. Gastado: {{spent}}',
  },
  'budget.warning.carried_in': {
    title: 'Alerta de presupuesto',
    message:
      'El presupuesto "{{budgetName}}" ha alcanzado el {{percentUsed}}% de lo disponible en {{period}}: {{spent}} gastados de {{available}} disponibles (límite de {{limit}} + {{carried}} arrastrados de periodos anteriores)',
  },
  'budget.warning.overspent_in': {
    title: 'Alerta de presupuesto',
    message:
      'El presupuesto "{{budgetName}}" ha alcanzado el {{percentUsed}}% de lo disponible en {{period}}: {{spent}} gastados de {{available}} disponibles (límite de {{limit}} − {{carried}} de exceso de periodos anteriores)',
  },
  'goal.behind': {
    title: '«{{goal}}» no llegará a su fecha a este ritmo',
    message:
      'Ahorro al mes: {{pace}}, necesario: {{required}}. Previsión: {{forecast}}. Fecha objetivo: {{dueDate}}.{{note}}',
  },
  'goal.stalled': {
    title: '«{{goal}}» no crece',
    message:
      'El ahorro no ha crecido en los últimos meses completos ({{months}}). Necesario al mes: {{required}}. Fecha objetivo: {{dueDate}}.{{note}}',
  },
  'goal.not_feasible': {
    title: '«{{goal}}»: la fecha no es realista',
    message:
      'Necesario al mes: {{required}}, libre tras los presupuestos: {{free}}. Fecha objetivo: {{dueDate}}. Puedes mover la fecha o reducir el importe.{{note}}',
  },
  'goal.overdue': {
    title: '«{{goal}}»: la fecha ha pasado',
    message: 'La fecha era el {{dueDate}}. Falta por ahorrar: {{remaining}}.',
  },
  'monthly.recap': {
    title: '{{month}}: tu mes en resumen',
    message:
      'Ingresos {{income}}, gastos {{spent}}, saldo {{net}}. Lo que más cambió: {{changes}}. Filas que aún esperan en Review: {{waiting}}.',
  },
  'monthly.recap.plain': {
    title: '{{month}}: tu mes en resumen',
    message:
      'Ingresos {{income}}, gastos {{spent}}, saldo {{net}}. Filas que aún esperan en Review: {{waiting}}.',
  },
  'subscription.detected': {
    title: 'Suscripciones detectadas',
    message: 'Pagos recurrentes encontrados: {{vendors}}',
  },
  'subscription.upcoming': {
    title: 'Cargos de suscripción próximos',
    message: 'Pronto se cobrarán: {{charges}}',
  },
  'subscription.upcoming.one': {
    title: 'Cargo de suscripción próximo',
    message: 'Pronto se cobrará: {{charges}}',
  },
  'tax.threshold.warning': {
    title: 'Umbral de registro fiscal',
    message:
      'La facturación ha alcanzado el {{percentUsed}}% del umbral de {{threshold}} {{currency}}',
  },
  'tax.threshold.reached': {
    title: 'Umbral de registro alcanzado',
    message: 'La facturación ha alcanzado el umbral de {{threshold}} {{currency}}',
  },
  'tax.deadline.vat': {
    title: 'Declaración de IVA ({{period}}) próxima a vencer',
    message: 'La declaración de IVA {{period}} ({{range}}) vence el {{dueDate}}.',
  },
  'tax.deadline.vat.overdue': {
    title: 'Declaración de IVA ({{period}}) vencida',
    message: 'Vencía el {{dueDate}} y no está presentada.',
  },
  'tax.deadline.income': {
    title: 'Declaración del impuesto sobre la renta próxima a vencer',
    message: '{{returnName}} de {{taxYear}} vence el {{dueDate}}',
  },
  'tax.rates.official': {
    title: 'Los tipos de IVA oficiales difieren de los suyos',
    message:
      'Los tipos de IVA oficiales ({{country}}) difieren de los suyos. Revíselos en la configuración fiscal.',
  },
};

const pt: TranslationMap = {
  'rule.matched': {
    title: 'A regra “{{rule}}” foi aplicada',
    message: '{{payee}}, {{amount}}, conta {{account}}',
  },
  'rule.matched.no_account': {
    title: 'A regra “{{rule}}” foi aplicada',
    message: '{{payee}}, {{amount}}',
  },
  'rule.matched.more': {
    title: 'A regra “{{rule}}” foi aplicada',
    message: 'Mais linhas novas: {{count}}',
  },
  'subscription.price_changed': {
    title: 'Preço da subscrição alterado',
    message:
      '{{vendor}}: {{previous}} → {{current}} {{currency}} ({{delta}} por cobrança, {{yearly}} por ano)',
  },
  'review.waiting': {
    title: 'Aguardando revisão',
    message: '{{count}} itens aguardam na caixa de revisão',
  },
  'note.mentioned': {
    title: 'Você foi mencionado numa nota',
    message: '{{actorName}} mencionou você: {{excerpt}}',
  },
  'statement.uploaded': {
    title: 'Extrato enviado',
    message: '{{actorName}} enviou o extrato "{{statementName}}"',
  },
  'import.committed': {
    title: 'Importação concluída',
    message: 'Transações importadas por {{actorName}}: {{transactionCount}}',
  },
  'category.created': {
    title: 'Categoria criada',
    message: '{{actorName}} criou a categoria "{{categoryName}}"',
  },
  'category.updated': {
    title: 'Categoria atualizada',
    message: '{{actorName}} atualizou a categoria "{{categoryName}}"',
  },
  'category.deleted': {
    title: 'Categoria excluída',
    message: '{{actorName}} excluiu a categoria "{{categoryName}}"',
  },
  'member.invited': {
    title: 'Novo membro convidado',
    message: '{{actorName}} convidou {{invitedEmail}}',
  },
  'member.joined': { title: 'Membro entrou', message: '{{memberName}} entrou no workspace' },
  'data.deleted': {
    title: 'Dados excluídos',
    message: '{{actorName}} excluiu {{count}} registros',
  },
  'workspace.updated': {
    title: 'Configurações do workspace atualizadas',
    message: '{{actorName}} atualizou as configurações do workspace',
  },
  'parsing.error': {
    title: 'Erro ao analisar extrato',
    message: 'Não foi possível processar o extrato',
  },
  'parsing.error.named': {
    title: 'Erro ao analisar extrato',
    message: 'Não foi possível processar o extrato "{{statementName}}"',
  },
  'parsing.locked': {
    title: 'Extrato protegido por senha',
    message: 'O arquivo do extrato está protegido por senha. Envie uma cópia sem senha',
  },
  'parsing.locked.named': {
    title: 'Extrato protegido por senha',
    message: 'O arquivo "{{statementName}}" está protegido por senha. Envie uma cópia sem senha',
  },
  'parsing.damaged': {
    title: 'Arquivo do extrato danificado',
    message:
      'O arquivo do extrato está danificado e não pode ser lido. Baixe-o novamente no seu banco',
  },
  'parsing.damaged.named': {
    title: 'Arquivo do extrato danificado',
    message:
      'O arquivo "{{statementName}}" está danificado e não pode ser lido. Baixe-o novamente no seu banco',
  },
  'parsing.unreadable': {
    title: 'O arquivo do extrato não pode ser lido aqui',
    message:
      'O arquivo do extrato não pode ser lido aqui. Abra-o em outro leitor de PDF, como o Firefox, imprima-o como um novo PDF e envie esse',
  },
  'parsing.unreadable.named': {
    title: 'O arquivo do extrato não pode ser lido aqui',
    message:
      'O arquivo "{{statementName}}" não pode ser lido aqui. Abra-o em outro leitor de PDF, como o Firefox, imprima-o como um novo PDF e envie esse',
  },
  'import.failed': { title: 'Importação falhou', message: 'A importação falhou' },
  'backup.failed': {
    title: 'Cópia de segurança falhou',
    message:
      'A cópia de segurança agendada de «{{workspace}}» falhou. Abra as definições de cópia de segurança para ver o motivo',
  },
  'import.failed.named': {
    title: 'Importação falhou',
    message: 'A importação do extrato "{{statementName}}" falhou',
  },
  'transactions.uncategorized': {
    title: 'Transações sem categoria',
    message: '{{count}} transações precisam de categorização',
  },
  'receipt.uncategorized': {
    title: 'Recibo sem categoria',
    message: 'Um recibo sem categoria foi encontrado',
  },
  'receipt.uncategorized.named': {
    title: 'Recibo sem categoria',
    message: 'O recibo "{{receiptName}}" não tem categoria',
  },
  'payable.marked_paid': {
    title: 'Pagamento marcado como pago',
    message: '{{vendor}} foi marcado como pago',
  },
  'payable.overdue': {
    title: 'Pagamento atrasado',
    message: '{{amount}} a {{vendor}} venceu a {{dueDate}}',
  },
  'payable.due_soon': {
    title: 'Pagamento próximo',
    message: '{{amount}} a {{vendor}} vence a {{dueDate}}',
  },
  'budget.exceeded': {
    title: 'Orçamento excedido',
    message:
      'O orçamento "{{budgetName}}" excedeu o limite de {{period}}: {{spent}} gastos de {{limit}} ({{percentUsed}}%)',
  },
  'budget.exceeded.past': {
    title: 'Orçamento excedido',
    message: 'O orçamento "{{budgetName}}" passou do limite em {{period}}',
  },
  'budget.warning': {
    title: 'Alerta de orçamento',
    message:
      'O orçamento "{{budgetName}}" atingiu {{percentUsed}}% do limite de {{period}}: {{spent}} gastos de {{limit}}',
  },
  'budget.exceeded.carried_in': {
    title: 'Orçamento excedido',
    message:
      'O orçamento "{{budgetName}}" foi excedido em {{period}}: {{spent}} gastos de {{available}} disponíveis, {{percentUsed}}% (limite de {{limit}} + {{carried}} transportados de períodos anteriores)',
  },
  'budget.exceeded.overspent_in': {
    title: 'Orçamento excedido',
    message:
      'O orçamento "{{budgetName}}" foi excedido em {{period}}: {{spent}} gastos de {{available}} disponíveis, {{percentUsed}}% (limite de {{limit}} − {{carried}} de excesso de períodos anteriores)',
  },
  'budget.exceeded.nothing_left': {
    title: 'Orçamento excedido',
    message:
      'O orçamento "{{budgetName}}" não tinha mais nada para gastar em {{period}}: {{carried}} de excesso de períodos anteriores foram transportados e consumiram o limite de {{limit}}. Gasto: {{spent}}',
  },
  'budget.warning.carried_in': {
    title: 'Alerta de orçamento',
    message:
      'O orçamento "{{budgetName}}" atingiu {{percentUsed}}% do disponível em {{period}}: {{spent}} gastos de {{available}} disponíveis (limite de {{limit}} + {{carried}} transportados de períodos anteriores)',
  },
  'budget.warning.overspent_in': {
    title: 'Alerta de orçamento',
    message:
      'O orçamento "{{budgetName}}" atingiu {{percentUsed}}% do disponível em {{period}}: {{spent}} gastos de {{available}} disponíveis (limite de {{limit}} − {{carried}} de excesso de períodos anteriores)',
  },
  'goal.behind': {
    title: '«{{goal}}» não chegará à data neste ritmo',
    message:
      'Guardado por mês: {{pace}}, necessário: {{required}}. Previsão: {{forecast}}. Data-alvo: {{dueDate}}.{{note}}',
  },
  'goal.stalled': {
    title: '«{{goal}}» não está crescendo',
    message:
      'A poupança não cresceu nos últimos meses completos ({{months}}). Necessário por mês: {{required}}. Data-alvo: {{dueDate}}.{{note}}',
  },
  'goal.not_feasible': {
    title: '«{{goal}}»: a data não é realista',
    message:
      'Necessário por mês: {{required}}, livre após os orçamentos: {{free}}. Data-alvo: {{dueDate}}. Você pode adiar a data ou reduzir o valor.{{note}}',
  },
  'goal.overdue': {
    title: '«{{goal}}»: a data passou',
    message: 'A data era {{dueDate}}. Falta guardar: {{remaining}}.',
  },
  'monthly.recap': {
    title: '{{month}}: seu mês em resumo',
    message:
      'Receitas {{income}}, despesas {{spent}}, saldo {{net}}. O que mais mudou: {{changes}}. Linhas ainda à espera no Review: {{waiting}}.',
  },
  'monthly.recap.plain': {
    title: '{{month}}: seu mês em resumo',
    message:
      'Receitas {{income}}, despesas {{spent}}, saldo {{net}}. Linhas ainda à espera no Review: {{waiting}}.',
  },
  'subscription.detected': {
    title: 'Assinaturas detectadas',
    message: 'Pagamentos recorrentes encontrados: {{vendors}}',
  },
  'subscription.upcoming': {
    title: 'Cobranças de assinatura próximas',
    message: 'A cobrar em breve: {{charges}}',
  },
  'subscription.upcoming.one': {
    title: 'Cobrança de assinatura próxima',
    message: 'A cobrar em breve: {{charges}}',
  },
  'tax.threshold.warning': {
    title: 'Limite de registo fiscal',
    message:
      'O volume de negócios atingiu {{percentUsed}}% do limite de {{threshold}} {{currency}}',
  },
  'tax.threshold.reached': {
    title: 'Limite de registo atingido',
    message: 'O volume de negócios atingiu o limite de {{threshold}} {{currency}}',
  },
  'tax.deadline.vat': {
    title: 'Declaração de IVA ({{period}}) a vencer em breve',
    message: 'A declaração de IVA {{period}} ({{range}}) vence a {{dueDate}}.',
  },
  'tax.deadline.vat.overdue': {
    title: 'Declaração de IVA ({{period}}) atrasada',
    message: 'Venceu a {{dueDate}} e não foi entregue.',
  },
  'tax.deadline.income': {
    title: 'Declaração do imposto sobre o rendimento a vencer em breve',
    message: '{{returnName}} de {{taxYear}} vence em {{dueDate}}',
  },
  'tax.rates.official': {
    title: 'As taxas de IVA oficiais diferem das suas',
    message:
      'As taxas de IVA oficiais ({{country}}) diferem das suas. Reveja-as nas definições fiscais.',
  },
};

const tr: TranslationMap = {
  'rule.matched': {
    title: '“{{rule}}” kuralı eşleşti',
    message: '{{payee}}, {{amount}}, hesap {{account}}',
  },
  'rule.matched.no_account': {
    title: '“{{rule}}” kuralı eşleşti',
    message: '{{payee}}, {{amount}}',
  },
  'rule.matched.more': {
    title: '“{{rule}}” kuralı eşleşti',
    message: 'Diğer yeni satırlar: {{count}}',
  },
  'subscription.price_changed': {
    title: 'Abonelik fiyatı değişti',
    message:
      '{{vendor}}: {{previous}} → {{current}} {{currency}} (tahsilat başına {{delta}}, yılda {{yearly}})',
  },
  'review.waiting': {
    title: 'İnceleme bekliyor',
    message: '{{count}} öğe inceleme gelen kutusunda bekliyor',
  },
  'note.mentioned': {
    title: 'Bir notta sizden bahsedildi',
    message: '{{actorName}} sizden bahsetti: {{excerpt}}',
  },
  'statement.uploaded': {
    title: 'Hesap özeti yüklendi',
    message: '{{actorName}} "{{statementName}}" hesap özetini yükledi',
  },
  'import.committed': {
    title: 'İçe aktarma tamamlandı',
    message: '{{actorName}} bir içe aktarmayı tamamladı. Eklenen işlemler: {{transactionCount}}',
  },
  'category.created': {
    title: 'Kategori oluşturuldu',
    message: '{{actorName}} "{{categoryName}}" kategorisini oluşturdu',
  },
  'category.updated': {
    title: 'Kategori güncellendi',
    message: '{{actorName}} "{{categoryName}}" kategorisini güncelledi',
  },
  'category.deleted': {
    title: 'Kategori silindi',
    message: '{{actorName}} "{{categoryName}}" kategorisini sildi',
  },
  'member.invited': {
    title: 'Yeni üye davet edildi',
    message: '{{actorName}} {{invitedEmail}} adresini davet etti',
  },
  'member.joined': { title: 'Üye katıldı', message: "{{memberName}} workspace'e katıldı" },
  'data.deleted': { title: 'Veriler silindi', message: '{{actorName}} {{count}} kayıt sildi' },
  'workspace.updated': {
    title: 'Workspace ayarları güncellendi',
    message: '{{actorName}} workspace ayarlarını güncelledi',
  },
  'parsing.error': { title: 'Hesap özeti ayrıştırma hatası', message: 'Hesap özeti işlenemedi' },
  'parsing.error.named': {
    title: 'Hesap özeti ayrıştırma hatası',
    message: '"{{statementName}}" hesap özeti işlenemedi',
  },
  'parsing.locked': {
    title: 'Hesap özeti parola korumalı',
    message: 'Hesap özeti dosyası parola korumalı. Parolasız bir kopya yükleyin',
  },
  'parsing.locked.named': {
    title: 'Hesap özeti parola korumalı',
    message: '"{{statementName}}" dosyası parola korumalı. Parolasız bir kopya yükleyin',
  },
  'parsing.damaged': {
    title: 'Hesap özeti dosyası bozuk',
    message: 'Hesap özeti dosyası bozuk ve okunamıyor. Bankanızdan yeniden indirin',
  },
  'parsing.damaged.named': {
    title: 'Hesap özeti dosyası bozuk',
    message: '"{{statementName}}" dosyası bozuk ve okunamıyor. Bankanızdan yeniden indirin',
  },
  'parsing.unreadable': {
    title: 'Hesap özeti dosyası burada okunamıyor',
    message:
      'Hesap özeti dosyası burada okunamıyor. Firefox gibi başka bir PDF görüntüleyicide açın, yeni bir PDF olarak yazdırın ve onu yükleyin',
  },
  'parsing.unreadable.named': {
    title: 'Hesap özeti dosyası burada okunamıyor',
    message:
      '"{{statementName}}" dosyası burada okunamıyor. Firefox gibi başka bir PDF görüntüleyicide açın, yeni bir PDF olarak yazdırın ve onu yükleyin',
  },
  'import.failed': { title: 'İçe aktarma başarısız', message: 'İçe aktarma başarısız oldu' },
  'backup.failed': {
    title: 'Yedekleme başarısız',
    message:
      '"{{workspace}}" için planlanan yedekleme başarısız oldu. Nedenini görmek için yedekleme ayarlarını açın',
  },
  'import.failed.named': {
    title: 'İçe aktarma başarısız',
    message: '"{{statementName}}" hesap özetinin içe aktarması başarısız oldu',
  },
  'transactions.uncategorized': {
    title: 'Kategorisiz işlemler',
    message: '{{count}} işlem kategori seçimi gerektiriyor',
  },
  'receipt.uncategorized': {
    title: 'Kategorisiz makbuz',
    message: 'Kategorisiz bir makbuz bulundu',
  },
  'receipt.uncategorized.named': {
    title: 'Kategorisiz makbuz',
    message: '"{{receiptName}}" makbuzunun kategorisi yok',
  },
  'payable.marked_paid': {
    title: 'Ödeme yapıldı olarak işaretlendi',
    message: '{{vendor}} ödendi olarak işaretlendi',
  },
  'payable.overdue': {
    title: 'Ödeme gecikmiş',
    message: '{{vendor}}: {{amount}}, son ödeme tarihi {{dueDate}} idi',
  },
  'payable.due_soon': {
    title: 'Ödeme yakında',
    message: '{{vendor}}: {{amount}}, son ödeme tarihi {{dueDate}}',
  },
  'budget.exceeded': {
    title: 'Bütçe aşıldı',
    message:
      '"{{budgetName}}" bütçesi {{period}} limitini aştı: {{limit}} limitin {{spent}} kadarı harcandı ({{percentUsed}}%)',
  },
  'budget.exceeded.past': {
    title: 'Bütçe aşıldı',
    message: '"{{budgetName}}" bütçesi {{period}} döneminde limitini aştı',
  },
  'budget.warning': {
    title: 'Bütçe uyarısı',
    message:
      '"{{budgetName}}" bütçesi {{period}} limitinin %{{percentUsed}} oranına ulaştı: {{limit}} limitin {{spent}} kadarı harcandı',
  },
  'budget.exceeded.carried_in': {
    title: 'Bütçe aşıldı',
    message:
      '"{{budgetName}}" bütçesi {{period}} için aşıldı: kullanılabilir {{available}} tutarın {{spent}} kadarı harcandı, %{{percentUsed}} ({{limit}} limit + önceki dönemlerden aktarılan {{carried}})',
  },
  'budget.exceeded.overspent_in': {
    title: 'Bütçe aşıldı',
    message:
      '"{{budgetName}}" bütçesi {{period}} için aşıldı: kullanılabilir {{available}} tutarın {{spent}} kadarı harcandı, %{{percentUsed}} ({{limit}} limit − önceki dönemlerdeki {{carried}} aşım)',
  },
  'budget.exceeded.nothing_left': {
    title: 'Bütçe aşıldı',
    message:
      '"{{budgetName}}" bütçesinde {{period}} için harcanacak bir şey kalmadı: önceki dönemlerdeki {{carried}} aşım aktarıldı ve {{limit}} limitin tamamını kullandı. Harcanan: {{spent}}',
  },
  'budget.warning.carried_in': {
    title: 'Bütçe uyarısı',
    message:
      '"{{budgetName}}" bütçesi {{period}} için kullanılabilir tutarın %{{percentUsed}} oranına ulaştı: kullanılabilir {{available}} tutarın {{spent}} kadarı harcandı ({{limit}} limit + önceki dönemlerden aktarılan {{carried}})',
  },
  'budget.warning.overspent_in': {
    title: 'Bütçe uyarısı',
    message:
      '"{{budgetName}}" bütçesi {{period}} için kullanılabilir tutarın %{{percentUsed}} oranına ulaştı: kullanılabilir {{available}} tutarın {{spent}} kadarı harcandı ({{limit}} limit − önceki dönemlerdeki {{carried}} aşım)',
  },
  'goal.behind': {
    title: '“{{goal}}” bu hızla tarihine yetişmez',
    message:
      'Ayda biriken: {{pace}}, gereken: {{required}}. Tahmin: {{forecast}}. Hedef tarih: {{dueDate}}.{{note}}',
  },
  'goal.stalled': {
    title: '“{{goal}}” büyümüyor',
    message:
      'Son tam aylarda ({{months}}) birikim artmadı. Ayda gereken: {{required}}. Hedef tarih: {{dueDate}}.{{note}}',
  },
  'goal.not_feasible': {
    title: '“{{goal}}”: tarih gerçekçi değil',
    message:
      'Ayda gereken: {{required}}, bütçelerden sonra kalan: {{free}}. Hedef tarih: {{dueDate}}. Tarihi erteleyebilir veya hedef tutarı düşürebilirsiniz.{{note}}',
  },
  'goal.overdue': {
    title: '“{{goal}}”: tarihi geçti',
    message: 'Hedef tarih: {{dueDate}}. Biriktirilmesi gereken: {{remaining}}.',
  },
  'monthly.recap': {
    title: '{{month}}: ayın özeti',
    message:
      "Gelir {{income}}, harcama {{spent}}, net {{net}}. En çok değişenler: {{changes}}. Review'da bekleyen satırlar: {{waiting}}.",
  },
  'monthly.recap.plain': {
    title: '{{month}}: ayın özeti',
    message:
      "Gelir {{income}}, harcama {{spent}}, net {{net}}. Review'da bekleyen satırlar: {{waiting}}.",
  },
  'subscription.detected': {
    title: 'Abonelikler tespit edildi',
    message: 'Tekrarlayan ödemeler bulundu: {{vendors}}',
  },
  'subscription.upcoming': {
    title: 'Yaklaşan abonelik ödemeleri',
    message: 'Yakında tahsil edilecek: {{charges}}',
  },
  'subscription.upcoming.one': {
    title: 'Yaklaşan abonelik ödemesi',
    message: 'Yakında tahsil edilecek: {{charges}}',
  },
  'tax.threshold.warning': {
    title: 'Vergi kayıt eşiği',
    message: 'Ciro, {{threshold}} {{currency}} kayıt eşiğinin %{{percentUsed}} düzeyine ulaştı',
  },
  'tax.threshold.reached': {
    title: 'Kayıt eşiğine ulaşıldı',
    message: 'Ciro, {{threshold}} {{currency}} kayıt eşiğine ulaştı',
  },
  'tax.deadline.vat': {
    title: 'KDV beyannamesinin teslim tarihi yaklaşıyor ({{period}})',
    message: 'KDV beyannamesi ({{period}}, {{range}}) için son tarih: {{dueDate}}.',
  },
  'tax.deadline.vat.overdue': {
    title: 'KDV beyannamesi gecikmiş ({{period}})',
    message: 'Son tarih {{dueDate}} idi ve beyanname verilmedi.',
  },
  'tax.deadline.income': {
    title: 'Gelir vergisi beyannamesinin teslim tarihi yaklaşıyor',
    message: '{{returnName}} ({{taxYear}}) için son teslim tarihi {{dueDate}}',
  },
  'tax.rates.official': {
    title: 'Resmî KDV oranları sizinkilerden farklı',
    message:
      'Resmî KDV oranları ({{country}}) sizinkilerden farklı. Bunları vergi ayarlarında kontrol edin.',
  },
};

const uk: TranslationMap = {
  'rule.matched': {
    title: 'Спрацювало правило «{{rule}}»',
    message: '{{payee}}, {{amount}}, рахунок {{account}}',
  },
  'rule.matched.no_account': {
    title: 'Спрацювало правило «{{rule}}»',
    message: '{{payee}}, {{amount}}',
  },
  'rule.matched.more': {
    title: 'Спрацювало правило «{{rule}}»',
    message: 'Ще нових рядків: {{count}}',
  },
  'subscription.price_changed': {
    title: 'Підписка подорожчала',
    message:
      '{{vendor}}: було {{previous}}, стало {{current}} {{currency}} ({{delta}} за списання, {{yearly}} на рік)',
  },
  'review.waiting': {
    title: 'Чекають на розбір',
    message: '{{count}} елементів чекають у вхідних на розбір',
  },
  'note.mentioned': {
    title: 'Вас згадали в нотатці',
    message: '{{actorName}} згадав(ла) вас: {{excerpt}}',
  },
  'statement.uploaded': {
    title: 'Виписка завантажена',
    message: '{{actorName}} завантажив(ла) виписку "{{statementName}}"',
  },
  'import.committed': {
    title: 'Імпорт завершено',
    message: '{{actorName}} імпортував(ла) транзакцій: {{transactionCount}}',
  },
  'category.created': {
    title: 'Категорія створена',
    message: '{{actorName}} створив(ла) категорію "{{categoryName}}"',
  },
  'category.updated': {
    title: 'Категорія оновлена',
    message: '{{actorName}} оновив(ла) категорію "{{categoryName}}"',
  },
  'category.deleted': {
    title: 'Категорія видалена',
    message: '{{actorName}} видалив(ла) категорію "{{categoryName}}"',
  },
  'member.invited': {
    title: 'Запрошено нового учасника',
    message: '{{actorName}} запросив(ла) {{invitedEmail}}',
  },
  'member.joined': {
    title: 'Учасник приєднався',
    message: '{{memberName}} приєднався(лась) до workspace',
  },
  'data.deleted': {
    title: 'Дані видалено',
    message: '{{actorName}} видалив(ла) {{count}} записів',
  },
  'workspace.updated': {
    title: 'Налаштування workspace оновлено',
    message: '{{actorName}} оновив(ла) налаштування workspace',
  },
  'parsing.error': { title: 'Помилка обробки виписки', message: 'Не вдалося обробити виписку' },
  'parsing.error.named': {
    title: 'Помилка обробки виписки',
    message: 'Не вдалося обробити виписку "{{statementName}}"',
  },
  'parsing.locked': {
    title: 'Виписка захищена паролем',
    message: 'Файл виписки захищено паролем. Завантажте копію без пароля',
  },
  'parsing.locked.named': {
    title: 'Виписка захищена паролем',
    message: 'Файл "{{statementName}}" захищено паролем. Завантажте копію без пароля',
  },
  'parsing.damaged': {
    title: 'Файл виписки пошкоджено',
    message: 'Файл виписки пошкоджено, його не можна прочитати. Завантажте його знову з банку',
  },
  'parsing.damaged.named': {
    title: 'Файл виписки пошкоджено',
    message:
      'Файл "{{statementName}}" пошкоджено, його не можна прочитати. Завантажте його знову з банку',
  },
  'parsing.unreadable': {
    title: 'Файл виписки не читається тут',
    message:
      'Файл виписки не вдається прочитати тут. Відкрийте його в іншій програмі для PDF, наприклад у Firefox, надрукуйте в новий PDF і завантажте його',
  },
  'parsing.unreadable.named': {
    title: 'Файл виписки не читається тут',
    message:
      'Файл "{{statementName}}" не вдається прочитати тут. Відкрийте його в іншій програмі для PDF, наприклад у Firefox, надрукуйте в новий PDF і завантажте його',
  },
  'import.failed': { title: 'Помилка імпорту', message: 'Імпорт завершився з помилкою' },
  'backup.failed': {
    title: 'Резервну копію не створено',
    message:
      'Планова резервна копія «{{workspace}}» не створилася. Відкрийте налаштування резервного копіювання, щоб дізнатися причину',
  },
  'import.failed.named': {
    title: 'Помилка імпорту',
    message: 'Імпорт виписки "{{statementName}}" завершився з помилкою',
  },
  'transactions.uncategorized': {
    title: 'Транзакції без категорії',
    message: '{{count}} транзакцій потребують вибору категорії',
  },
  'receipt.uncategorized': { title: 'Чек без категорії', message: 'Знайдено чек без категорії' },
  'receipt.uncategorized.named': {
    title: 'Чек без категорії',
    message: 'Чек "{{receiptName}}" не має категорії',
  },
  'payable.marked_paid': { title: 'Платіж оплачено', message: '{{vendor}} позначено як оплачений' },
  'payable.overdue': {
    title: 'Платіж прострочено',
    message: '{{vendor}}: {{amount}}, термін оплати був {{dueDate}}',
  },
  'payable.due_soon': {
    title: 'Платіж скоро',
    message: '{{vendor}}: {{amount}}, термін оплати {{dueDate}}',
  },
  'budget.exceeded': {
    title: 'Бюджет перевищено',
    message:
      'Бюджет "{{budgetName}}" перевищено за {{period}}: витрачено {{spent}} з {{limit}} ({{percentUsed}}%)',
  },
  'budget.exceeded.past': {
    title: 'Бюджет було перевищено',
    message: 'Бюджет "{{budgetName}}" вийшов за ліміт за {{period}}',
  },
  'budget.warning': {
    title: 'Попередження про бюджет',
    message:
      'Бюджет "{{budgetName}}" досяг {{percentUsed}}% ліміту за {{period}}: витрачено {{spent}} з {{limit}}',
  },
  'budget.exceeded.carried_in': {
    title: 'Бюджет перевищено',
    message:
      'Бюджет "{{budgetName}}" перевищено за {{period}}: витрачено {{spent}} з доступних {{available}}, {{percentUsed}}% (ліміт {{limit}} + {{carried}} перенесено з минулих періодів)',
  },
  'budget.exceeded.overspent_in': {
    title: 'Бюджет перевищено',
    message:
      'Бюджет "{{budgetName}}" перевищено за {{period}}: витрачено {{spent}} з доступних {{available}}, {{percentUsed}}% (ліміт {{limit}} − {{carried}} перевитрати минулих періодів)',
  },
  'budget.exceeded.nothing_left': {
    title: 'Бюджет перевищено',
    message:
      'У бюджеті "{{budgetName}}" на {{period}} нічого не лишилося: перевитрату минулих періодів {{carried}} перенесено, і вона з\'їла весь ліміт {{limit}}. Витрачено: {{spent}}',
  },
  'budget.warning.carried_in': {
    title: 'Попередження про бюджет',
    message:
      'Бюджет "{{budgetName}}" досяг {{percentUsed}}% доступного за {{period}}: витрачено {{spent}} з доступних {{available}} (ліміт {{limit}} + {{carried}} перенесено з минулих періодів)',
  },
  'budget.warning.overspent_in': {
    title: 'Попередження про бюджет',
    message:
      'Бюджет "{{budgetName}}" досяг {{percentUsed}}% доступного за {{period}}: витрачено {{spent}} з доступних {{available}} (ліміт {{limit}} − {{carried}} перевитрати минулих періодів)',
  },
  'goal.behind': {
    title: '«{{goal}}»: у такому темпі до терміну не встигнути',
    message:
      'Відкладається на місяць: {{pace}}, потрібно: {{required}}. Прогноз: {{forecast}}. Термін: {{dueDate}}.{{note}}',
  },
  'goal.stalled': {
    title: '«{{goal}}» не зростає',
    message:
      'За останні повні місяці ({{months}}) заощадження не зросли. Потрібно на місяць: {{required}}. Термін: {{dueDate}}.{{note}}',
  },
  'goal.not_feasible': {
    title: '«{{goal}}»: термін нереалістичний',
    message:
      'Потрібно на місяць: {{required}}, вільно після бюджетів: {{free}}. Термін: {{dueDate}}. Можна перенести термін або зменшити суму цілі.{{note}}',
  },
  'goal.overdue': {
    title: '«{{goal}}»: термін минув',
    message: 'Термін був {{dueDate}}. Залишилося накопичити: {{remaining}}.',
  },
  'monthly.recap': {
    title: '{{month}}: підсумки місяця',
    message:
      'Доходи {{income}}, витрати {{spent}}, підсумок {{net}}. Найбільше змінилися: {{changes}}. Рядків чекає в Review: {{waiting}}.',
  },
  'monthly.recap.plain': {
    title: '{{month}}: підсумки місяця',
    message:
      'Доходи {{income}}, витрати {{spent}}, підсумок {{net}}. Рядків чекає в Review: {{waiting}}.',
  },
  'subscription.detected': {
    title: 'Виявлено підписки',
    message: 'Знайдено регулярні платежі: {{vendors}}',
  },
  'subscription.upcoming': {
    title: 'Майбутні списання',
    message: 'Незабаром спишуться: {{charges}}',
  },
  'subscription.upcoming.one': {
    title: 'Майбутнє списання',
    message: 'Незабаром спишеться: {{charges}}',
  },
  'tax.threshold.warning': {
    title: 'Поріг податкової реєстрації',
    message: 'Оборот досяг {{percentUsed}}% порогу реєстрації ({{threshold}} {{currency}})',
  },
  'tax.threshold.reached': {
    title: 'Поріг реєстрації досягнуто',
    message: 'Оборот досяг порогу реєстрації {{threshold}} {{currency}}',
  },
  'tax.deadline.vat': {
    title: 'Скоро термін декларації з ПДВ за {{period}}',
    message: 'Декларацію з ПДВ за {{period}} ({{range}}) треба подати до {{dueDate}}.',
  },
  'tax.deadline.vat.overdue': {
    title: 'Прострочено декларацію з ПДВ за {{period}}',
    message: 'Термін був {{dueDate}}, декларацію не подано.',
  },
  'tax.deadline.income': {
    title: 'Скоро термін подання декларації про доходи',
    message: '{{returnName}} за {{taxYear}}: термін подання {{dueDate}}',
  },
  'tax.rates.official': {
    title: 'Офіційні ставки ПДВ відрізняються від ваших',
    message:
      'Офіційні ставки ПДВ ({{country}}) відрізняються від ваших. Перевірте їх у податкових налаштуваннях.',
  },
};

const zh: TranslationMap = {
  'rule.matched': {
    title: '规则“{{rule}}”已匹配',
    message: '{{payee}}，{{amount}}，账户 {{account}}',
  },
  'rule.matched.no_account': {
    title: '规则“{{rule}}”已匹配',
    message: '{{payee}}，{{amount}}',
  },
  'rule.matched.more': {
    title: '规则“{{rule}}”已匹配',
    message: '另有新记录：{{count}}',
  },
  'subscription.price_changed': {
    title: '订阅价格变动',
    message:
      '{{vendor}}：{{previous}} → {{current}} {{currency}}（每次 {{delta}}，每年 {{yearly}}）',
  },
  'review.waiting': {
    title: '待审核项目',
    message: '{{count}} 个项目在审核收件箱中等待',
  },
  'note.mentioned': {
    title: '有人在备注中提到了你',
    message: '{{actorName}} 提到了你：{{excerpt}}',
  },
  'statement.uploaded': {
    title: '对账单已上传',
    message: '{{actorName}} 上传了对账单 "{{statementName}}"',
  },
  'import.committed': {
    title: '导入完成',
    message: '{{actorName}} 完成了一次导入。新增交易：{{transactionCount}}',
  },
  'category.created': {
    title: '类别已创建',
    message: '{{actorName}} 创建了类别 "{{categoryName}}"',
  },
  'category.updated': {
    title: '类别已更新',
    message: '{{actorName}} 更新了类别 "{{categoryName}}"',
  },
  'category.deleted': {
    title: '类别已删除',
    message: '{{actorName}} 删除了类别 "{{categoryName}}"',
  },
  'member.invited': { title: '新成员已邀请', message: '{{actorName}} 邀请了 {{invitedEmail}}' },
  'member.joined': { title: '成员已加入', message: '{{memberName}} 加入了工作区' },
  'data.deleted': { title: '数据已删除', message: '{{actorName}} 删除了 {{count}} 条记录' },
  'workspace.updated': { title: '工作区设置已更新', message: '{{actorName}} 更新了工作区设置' },
  'parsing.error': { title: '对账单解析错误', message: '无法处理对账单' },
  'parsing.error.named': { title: '对账单解析错误', message: '无法处理对账单 "{{statementName}}"' },
  'parsing.locked': {
    title: '对账单受密码保护',
    message: '对账单文件受密码保护。请上传不带密码的副本',
  },
  'parsing.locked.named': {
    title: '对账单受密码保护',
    message: '文件 "{{statementName}}" 受密码保护。请上传不带密码的副本',
  },
  'parsing.damaged': {
    title: '对账单文件已损坏',
    message: '对账单文件已损坏，无法读取。请从银行重新下载',
  },
  'parsing.damaged.named': {
    title: '对账单文件已损坏',
    message: '文件 "{{statementName}}" 已损坏，无法读取。请从银行重新下载',
  },
  'parsing.unreadable': {
    title: '此处无法读取对账单文件',
    message:
      '此处无法读取对账单文件。请在其他 PDF 阅读器（例如 Firefox）中打开，打印为新的 PDF 后上传该文件',
  },
  'parsing.unreadable.named': {
    title: '此处无法读取对账单文件',
    message:
      '此处无法读取文件 "{{statementName}}"。请在其他 PDF 阅读器（例如 Firefox）中打开，打印为新的 PDF 后上传该文件',
  },
  'import.failed': { title: '导入失败', message: '导入失败' },
  'backup.failed': {
    title: '备份失败',
    message: '“{{workspace}}”的计划备份失败。请打开备份设置查看原因',
  },
  'import.failed.named': { title: '导入失败', message: '对账单 "{{statementName}}" 导入失败' },
  'transactions.uncategorized': { title: '未分类交易', message: '{{count}} 笔交易需要分类' },
  'receipt.uncategorized': { title: '未分类收据', message: '发现未分类的收据' },
  'receipt.uncategorized.named': { title: '未分类收据', message: '收据 "{{receiptName}}" 未分类' },
  'payable.marked_paid': { title: '应付款已标记为已付', message: '{{vendor}} 已标记为已付' },
  'payable.overdue': {
    title: '应付款逾期',
    message: '应付 {{vendor}} 的 {{amount}} 已于 {{dueDate}} 到期',
  },
  'payable.due_soon': {
    title: '应付款即将到期',
    message: '应付 {{vendor}} 的 {{amount}} 将于 {{dueDate}} 到期',
  },
  'budget.exceeded': {
    title: '预算超支',
    message:
      '预算 "{{budgetName}}" 已超出 {{period}} 的限额：已花费 {{spent}}，限额 {{limit}}（{{percentUsed}}%）',
  },
  'budget.exceeded.past': {
    title: '预算曾超出',
    message: '预算 "{{budgetName}}" 在 {{period}} 超出限额',
  },
  'budget.warning': {
    title: '预算预警',
    message:
      '预算 "{{budgetName}}" 已达到 {{period}} 限额的 {{percentUsed}}%：已花费 {{spent}}，限额 {{limit}}',
  },
  'budget.exceeded.carried_in': {
    title: '预算超支',
    message:
      '预算 "{{budgetName}}" 在 {{period}} 已超支：可用 {{available}}，已花费 {{spent}}，{{percentUsed}}%（限额 {{limit}} + 从之前周期结转的 {{carried}}）',
  },
  'budget.exceeded.overspent_in': {
    title: '预算超支',
    message:
      '预算 "{{budgetName}}" 在 {{period}} 已超支：可用 {{available}}，已花费 {{spent}}，{{percentUsed}}%（限额 {{limit}} − 之前周期超支的 {{carried}}）',
  },
  'budget.exceeded.nothing_left': {
    title: '预算超支',
    message:
      '预算 "{{budgetName}}" 在 {{period}} 已无余额：之前周期超支的 {{carried}} 已结转进来，用完了 {{limit}} 的限额。已花费：{{spent}}',
  },
  'budget.warning.carried_in': {
    title: '预算预警',
    message:
      '预算 "{{budgetName}}" 已达到 {{period}} 可用金额的 {{percentUsed}}%：可用 {{available}}，已花费 {{spent}}（限额 {{limit}} + 从之前周期结转的 {{carried}}）',
  },
  'budget.warning.overspent_in': {
    title: '预算预警',
    message:
      '预算 "{{budgetName}}" 已达到 {{period}} 可用金额的 {{percentUsed}}%：可用 {{available}}，已花费 {{spent}}（限额 {{limit}} − 之前周期超支的 {{carried}}）',
  },
  'goal.behind': {
    title: '“{{goal}}”：照此速度无法按期完成',
    message:
      '每月存入：{{pace}}，需要：{{required}}。预计完成：{{forecast}}。目标日期：{{dueDate}}。{{note}}',
  },
  'goal.stalled': {
    title: '“{{goal}}”没有增长',
    message:
      '最近的完整月份（{{months}}）里存款没有增加。每月需要：{{required}}。目标日期：{{dueDate}}。{{note}}',
  },
  'goal.not_feasible': {
    title: '“{{goal}}”：目标日期不现实',
    message:
      '每月需要：{{required}}，扣除预算后可用：{{free}}。目标日期：{{dueDate}}。您可以推迟日期或降低目标金额。{{note}}',
  },
  'goal.overdue': {
    title: '“{{goal}}”：已过目标日期',
    message: '目标日期是 {{dueDate}}。还需存入：{{remaining}}。',
  },
  'monthly.recap': {
    title: '{{month}}：本月回顾',
    message:
      '收入 {{income}}，支出 {{spent}}，净额 {{net}}。 变化最大：{{changes}}。 仍在 Review 中等待的行：{{waiting}}。',
  },
  'monthly.recap.plain': {
    title: '{{month}}：本月回顾',
    message:
      '收入 {{income}}，支出 {{spent}}，净额 {{net}}。 仍在 Review 中等待的行：{{waiting}}。',
  },
  'subscription.detected': { title: '检测到订阅', message: '发现定期付款：{{vendors}}' },
  'subscription.upcoming': {
    title: '即将扣费的订阅',
    message: '{{charges}} 即将扣费',
  },
  'subscription.upcoming.one': {
    title: '即将扣费的订阅',
    message: '{{charges}} 即将扣费',
  },
  'tax.threshold.warning': {
    title: '税务登记门槛',
    message: '营业额已达到登记门槛 {{threshold}} {{currency}} 的 {{percentUsed}}%',
  },
  'tax.threshold.reached': {
    title: '已达到登记门槛',
    message: '营业额已达到 {{threshold}} {{currency}} 的登记门槛',
  },
  'tax.deadline.vat': {
    title: '{{period}}增值税申报即将到期',
    message: '{{period}}增值税申报（{{range}}）的截止日期为 {{dueDate}}。',
  },
  'tax.deadline.vat.overdue': {
    title: '{{period}}增值税申报已逾期',
    message: '截止日期为 {{dueDate}}，尚未提交。',
  },
  'tax.deadline.income': {
    title: '个人所得税申报即将到期',
    message: '{{returnName}}（{{taxYear}}）的申报截止日期为 {{dueDate}}',
  },
  'tax.rates.official': {
    title: '官方增值税税率与您的不同',
    message: '{{country}}的官方增值税税率与您的不同。请在税务设置中核对。',
  },
};

const pl: TranslationMap = {
  'rule.matched': {
    title: 'Zadziałała reguła „{{rule}}”',
    message: '{{payee}}, {{amount}}, konto {{account}}',
  },
  'rule.matched.no_account': {
    title: 'Zadziałała reguła „{{rule}}”',
    message: '{{payee}}, {{amount}}',
  },
  'rule.matched.more': {
    title: 'Zadziałała reguła „{{rule}}”',
    message: 'Kolejne nowe wiersze: {{count}}',
  },
  'subscription.price_changed': {
    title: 'Zmiana ceny subskrypcji',
    message:
      '{{vendor}}: {{previous}} → {{current}} {{currency}} ({{delta}} za obciążenie, {{yearly}} rocznie)',
  },
  'review.waiting': {
    title: 'Oczekują na przegląd',
    message: '{{count}} pozycji czeka w skrzynce przeglądu',
  },
  'note.mentioned': {
    title: 'Wspomniano o Tobie w notatce',
    message: '{{actorName}} wspomniał(a) o Tobie: {{excerpt}}',
  },
  'statement.uploaded': {
    title: 'Wyciąg przesłany',
    message: '{{actorName}} przesłał(a) wyciąg "{{statementName}}"',
  },
  'import.committed': {
    title: 'Import zakończony',
    message: 'Transakcje zaimportowane przez {{actorName}}: {{transactionCount}}',
  },
  'category.created': {
    title: 'Kategoria utworzona',
    message: '{{actorName}} utworzył(a) kategorię "{{categoryName}}"',
  },
  'category.updated': {
    title: 'Kategoria zaktualizowana',
    message: '{{actorName}} zaktualizował(a) kategorię "{{categoryName}}"',
  },
  'category.deleted': {
    title: 'Kategoria usunięta',
    message: '{{actorName}} usunął/usunęła kategorię "{{categoryName}}"',
  },
  'member.invited': {
    title: 'Zaproszono nowego członka',
    message: '{{actorName}} zaprosił(a) {{invitedEmail}}',
  },
  'member.joined': {
    title: 'Członek dołączył',
    message: '{{memberName}} dołączył(a) do workspace',
  },
  'data.deleted': {
    title: 'Dane usunięte',
    message: '{{actorName}} usunął/usunęła {{count}} rekordów',
  },
  'workspace.updated': {
    title: 'Ustawienia workspace zaktualizowane',
    message: '{{actorName}} zaktualizował(a) ustawienia workspace',
  },
  'parsing.error': {
    title: 'Błąd przetwarzania wyciągu',
    message: 'Nie udało się przetworzyć wyciągu',
  },
  'parsing.error.named': {
    title: 'Błąd przetwarzania wyciągu',
    message: 'Nie udało się przetworzyć wyciągu "{{statementName}}"',
  },
  'parsing.locked': {
    title: 'Wyciąg chroniony hasłem',
    message: 'Plik wyciągu jest chroniony hasłem. Prześlij kopię bez hasła',
  },
  'parsing.locked.named': {
    title: 'Wyciąg chroniony hasłem',
    message: 'Plik "{{statementName}}" jest chroniony hasłem. Prześlij kopię bez hasła',
  },
  'parsing.damaged': {
    title: 'Plik wyciągu jest uszkodzony',
    message:
      'Plik wyciągu jest uszkodzony i nie da się go odczytać. Pobierz go ponownie ze swojego banku',
  },
  'parsing.damaged.named': {
    title: 'Plik wyciągu jest uszkodzony',
    message:
      'Plik "{{statementName}}" jest uszkodzony i nie da się go odczytać. Pobierz go ponownie ze swojego banku',
  },
  'parsing.unreadable': {
    title: 'Nie można tu odczytać pliku wyciągu',
    message:
      'Nie można tu odczytać pliku wyciągu. Otwórz go w innej przeglądarce PDF, np. w Firefoksie, wydrukuj do nowego pliku PDF i prześlij ten plik',
  },
  'parsing.unreadable.named': {
    title: 'Nie można tu odczytać pliku wyciągu',
    message:
      'Nie można tu odczytać pliku "{{statementName}}". Otwórz go w innej przeglądarce PDF, np. w Firefoksie, wydrukuj do nowego pliku PDF i prześlij ten plik',
  },
  'import.failed': { title: 'Import nieudany', message: 'Import zakończył się błędem' },
  'backup.failed': {
    title: 'Kopia zapasowa nieudana',
    message:
      'Zaplanowana kopia zapasowa „{{workspace}}” nie powiodła się. Otwórz ustawienia kopii zapasowej, aby zobaczyć przyczynę',
  },
  'import.failed.named': {
    title: 'Import nieudany',
    message: 'Import wyciągu "{{statementName}}" zakończył się błędem',
  },
  'transactions.uncategorized': {
    title: 'Transakcje bez kategorii',
    message: '{{count}} transakcji wymaga kategoryzacji',
  },
  'receipt.uncategorized': {
    title: 'Paragon bez kategorii',
    message: 'Znaleziono paragon bez kategorii',
  },
  'receipt.uncategorized.named': {
    title: 'Paragon bez kategorii',
    message: 'Paragon "{{receiptName}}" nie ma kategorii',
  },
  'payable.marked_paid': {
    title: 'Płatność oznaczona jako zapłacona',
    message: '{{vendor}} został oznaczony jako zapłacony',
  },
  'payable.overdue': {
    title: 'Płatność zaległa',
    message: '{{vendor}}: {{amount}}, termin płatności minął {{dueDate}}',
  },
  'payable.due_soon': {
    title: 'Płatność wkrótce',
    message: '{{vendor}}: {{amount}}, termin płatności {{dueDate}}',
  },
  'budget.exceeded': {
    title: 'Budżet przekroczony',
    message:
      'Budżet "{{budgetName}}" przekroczył limit za {{period}}: wydano {{spent}} z {{limit}} ({{percentUsed}}%)',
  },
  'budget.exceeded.past': {
    title: 'Budżet został przekroczony',
    message: 'Budżet "{{budgetName}}" przekroczył limit za {{period}}',
  },
  'budget.warning': {
    title: 'Ostrzeżenie budżetowe',
    message:
      'Budżet "{{budgetName}}" osiągnął {{percentUsed}}% limitu za {{period}}: wydano {{spent}} z {{limit}}',
  },
  'budget.exceeded.carried_in': {
    title: 'Budżet przekroczony',
    message:
      'Budżet "{{budgetName}}" jest przekroczony za {{period}}: wydano {{spent}} z dostępnych {{available}}, {{percentUsed}}% (limit {{limit}} + {{carried}} przeniesione z wcześniejszych okresów)',
  },
  'budget.exceeded.overspent_in': {
    title: 'Budżet przekroczony',
    message:
      'Budżet "{{budgetName}}" jest przekroczony za {{period}}: wydano {{spent}} z dostępnych {{available}}, {{percentUsed}}% (limit {{limit}} − {{carried}} przekroczenia z wcześniejszych okresów)',
  },
  'budget.exceeded.nothing_left': {
    title: 'Budżet przekroczony',
    message:
      'W budżecie "{{budgetName}}" na {{period}} nic nie zostało: przekroczenie z wcześniejszych okresów ({{carried}}) zostało przeniesione i wyczerpało limit {{limit}}. Wydano: {{spent}}',
  },
  'budget.warning.carried_in': {
    title: 'Ostrzeżenie budżetowe',
    message:
      'Budżet "{{budgetName}}" osiągnął {{percentUsed}}% dostępnej kwoty za {{period}}: wydano {{spent}} z dostępnych {{available}} (limit {{limit}} + {{carried}} przeniesione z wcześniejszych okresów)',
  },
  'budget.warning.overspent_in': {
    title: 'Ostrzeżenie budżetowe',
    message:
      'Budżet "{{budgetName}}" osiągnął {{percentUsed}}% dostępnej kwoty za {{period}}: wydano {{spent}} z dostępnych {{available}} (limit {{limit}} − {{carried}} przekroczenia z wcześniejszych okresów)',
  },
  'goal.behind': {
    title: '„{{goal}}” w tym tempie nie zdąży na czas',
    message:
      'Odkładane miesięcznie: {{pace}}, potrzebne: {{required}}. Prognoza: {{forecast}}. Termin: {{dueDate}}.{{note}}',
  },
  'goal.stalled': {
    title: '„{{goal}}” nie rośnie',
    message:
      'W ostatnich pełnych miesiącach ({{months}}) oszczędności nie wzrosły. Potrzebne miesięcznie: {{required}}. Termin: {{dueDate}}.{{note}}',
  },
  'goal.not_feasible': {
    title: '„{{goal}}”: termin jest nierealny',
    message:
      'Potrzebne miesięcznie: {{required}}, wolne po budżetach: {{free}}. Termin: {{dueDate}}. Możesz przesunąć termin lub zmniejszyć kwotę celu.{{note}}',
  },
  'goal.overdue': {
    title: '„{{goal}}”: termin minął',
    message: 'Termin był {{dueDate}}. Pozostało odłożyć: {{remaining}}.',
  },
  'monthly.recap': {
    title: '{{month}}: podsumowanie miesiąca',
    message:
      'Przychody {{income}}, wydatki {{spent}}, bilans {{net}}. Najbardziej się zmieniły: {{changes}}. Wiersze wciąż czekające w Review: {{waiting}}.',
  },
  'monthly.recap.plain': {
    title: '{{month}}: podsumowanie miesiąca',
    message:
      'Przychody {{income}}, wydatki {{spent}}, bilans {{net}}. Wiersze wciąż czekające w Review: {{waiting}}.',
  },
  'subscription.detected': {
    title: 'Wykryto subskrypcje',
    message: 'Znaleziono płatności cykliczne: {{vendors}}',
  },
  'subscription.upcoming': {
    title: 'Nadchodzące opłaty subskrypcyjne',
    message: 'Wkrótce do zapłaty: {{charges}}',
  },
  'subscription.upcoming.one': {
    title: 'Nadchodząca opłata subskrypcyjna',
    message: 'Wkrótce do zapłaty: {{charges}}',
  },
  'tax.threshold.warning': {
    title: 'Próg rejestracji podatkowej',
    message: 'Obrót osiągnął {{percentUsed}}% progu rejestracji ({{threshold}} {{currency}})',
  },
  'tax.threshold.reached': {
    title: 'Osiągnięto próg rejestracji',
    message: 'Obrót osiągnął próg rejestracji {{threshold}} {{currency}}',
  },
  'tax.deadline.vat': {
    title: 'Deklaracja VAT za {{period}} wkrótce do złożenia',
    message: 'Deklarację VAT za {{period}} ({{range}}) należy złożyć do {{dueDate}}.',
  },
  'tax.deadline.vat.overdue': {
    title: 'Zaległa deklaracja VAT za {{period}}',
    message: 'Termin minął {{dueDate}}, deklaracja nie została złożona.',
  },
  'tax.deadline.income': {
    title: 'Deklaracja podatku dochodowego wkrótce do złożenia',
    message: '{{returnName}} za {{taxYear}} należy złożyć do {{dueDate}}',
  },
  'tax.rates.official': {
    title: 'Oficjalne stawki VAT różnią się od Twoich',
    message:
      'Oficjalne stawki VAT ({{country}}) różnią się od Twoich. Sprawdź je w ustawieniach podatkowych.',
  },
};

const it: TranslationMap = {
  'rule.matched': {
    title: 'La regola «{{rule}}» è scattata',
    message: '{{payee}}, {{amount}}, conto {{account}}',
  },
  'rule.matched.no_account': {
    title: 'La regola «{{rule}}» è scattata',
    message: '{{payee}}, {{amount}}',
  },
  'rule.matched.more': {
    title: 'La regola «{{rule}}» è scattata',
    message: 'Altre righe nuove: {{count}}',
  },
  'subscription.price_changed': {
    title: 'Prezzo abbonamento cambiato',
    message:
      '{{vendor}}: {{previous}} → {{current}} {{currency}} ({{delta}} per addebito, {{yearly}} all’anno)',
  },
  'review.waiting': {
    title: 'In attesa di revisione',
    message: '{{count}} elementi attendono nella posta di revisione',
  },
  'note.mentioned': {
    title: 'Sei stato menzionato in una nota',
    message: '{{actorName}} ti ha menzionato: {{excerpt}}',
  },
  'statement.uploaded': {
    title: 'Estratto conto caricato',
    message: '{{actorName}} ha caricato l\'estratto conto "{{statementName}}"',
  },
  'import.committed': {
    title: 'Importazione completata',
    message: 'Transazioni importate da {{actorName}}: {{transactionCount}}',
  },
  'category.created': {
    title: 'Categoria creata',
    message: '{{actorName}} ha creato la categoria "{{categoryName}}"',
  },
  'category.updated': {
    title: 'Categoria aggiornata',
    message: '{{actorName}} ha aggiornato la categoria "{{categoryName}}"',
  },
  'category.deleted': {
    title: 'Categoria eliminata',
    message: '{{actorName}} ha eliminato la categoria "{{categoryName}}"',
  },
  'member.invited': {
    title: 'Nuovo membro invitato',
    message: '{{actorName}} ha invitato {{invitedEmail}}',
  },
  'member.joined': { title: 'Membro entrato', message: '{{memberName}} è entrato nel workspace' },
  'data.deleted': {
    title: 'Dati eliminati',
    message: '{{actorName}} ha eliminato {{count}} record',
  },
  'workspace.updated': {
    title: 'Impostazioni workspace aggiornate',
    message: '{{actorName}} ha aggiornato le impostazioni del workspace',
  },
  'parsing.error': {
    title: 'Errore di analisi estratto conto',
    message: "Impossibile elaborare l'estratto conto",
  },
  'parsing.error.named': {
    title: 'Errore di analisi estratto conto',
    message: 'Impossibile elaborare l\'estratto conto "{{statementName}}"',
  },
  'parsing.locked': {
    title: 'Estratto conto protetto da password',
    message: "Il file dell'estratto conto è protetto da password. Carica una copia senza password",
  },
  'parsing.locked.named': {
    title: 'Estratto conto protetto da password',
    message: 'Il file "{{statementName}}" è protetto da password. Carica una copia senza password',
  },
  'parsing.damaged': {
    title: "File dell'estratto conto danneggiato",
    message:
      "Il file dell'estratto conto è danneggiato e non può essere letto. Scaricalo di nuovo dalla tua banca",
  },
  'parsing.damaged.named': {
    title: "File dell'estratto conto danneggiato",
    message:
      'Il file "{{statementName}}" è danneggiato e non può essere letto. Scaricalo di nuovo dalla tua banca',
  },
  'parsing.unreadable': {
    title: "Il file dell'estratto conto non si legge qui",
    message:
      "Il file dell'estratto conto non può essere letto qui. Aprilo in un altro lettore PDF, come Firefox, stampalo in un nuovo PDF e carica quello",
  },
  'parsing.unreadable.named': {
    title: "Il file dell'estratto conto non si legge qui",
    message:
      'Il file "{{statementName}}" non può essere letto qui. Aprilo in un altro lettore PDF, come Firefox, stampalo in un nuovo PDF e carica quello',
  },
  'import.failed': { title: 'Importazione fallita', message: "L'importazione è fallita" },
  'backup.failed': {
    title: 'Backup non riuscito',
    message:
      'Il backup pianificato di «{{workspace}}» non è riuscito. Apri le impostazioni di backup per vederne il motivo',
  },
  'import.failed.named': {
    title: 'Importazione fallita',
    message: 'L\'importazione dell\'estratto conto "{{statementName}}" è fallita',
  },
  'transactions.uncategorized': {
    title: 'Transazioni senza categoria',
    message: '{{count}} transazioni richiedono categorizzazione',
  },
  'receipt.uncategorized': {
    title: 'Ricevuta senza categoria',
    message: 'Trovata una ricevuta senza categoria',
  },
  'receipt.uncategorized.named': {
    title: 'Ricevuta senza categoria',
    message: 'La ricevuta "{{receiptName}}" non ha una categoria',
  },
  'payable.marked_paid': {
    title: 'Pagamento contrassegnato come pagato',
    message: '{{vendor}} è stato contrassegnato come pagato',
  },
  'payable.overdue': {
    title: 'Pagamento scaduto',
    message: '{{amount}} a {{vendor}} scadeva il {{dueDate}}',
  },
  'payable.due_soon': {
    title: 'Pagamento in scadenza',
    message: '{{amount}} a {{vendor}} scade il {{dueDate}}',
  },
  'budget.exceeded': {
    title: 'Budget superato',
    message:
      'Il budget "{{budgetName}}" ha superato il limite di {{period}}: spesi {{spent}} su {{limit}} ({{percentUsed}}%)',
  },
  'budget.exceeded.past': {
    title: 'Budget superato',
    message: 'Il budget "{{budgetName}}" ha superato il limite per {{period}}',
  },
  'budget.warning': {
    title: 'Avviso budget',
    message:
      'Il budget "{{budgetName}}" ha raggiunto il {{percentUsed}}% del limite di {{period}}: spesi {{spent}} su {{limit}}',
  },
  'budget.exceeded.carried_in': {
    title: 'Budget superato',
    message:
      'Il budget "{{budgetName}}" è superato per {{period}}: spesi {{spent}} su {{available}} disponibili, {{percentUsed}}% (limite di {{limit}} + {{carried}} riportati dai periodi precedenti)',
  },
  'budget.exceeded.overspent_in': {
    title: 'Budget superato',
    message:
      'Il budget "{{budgetName}}" è superato per {{period}}: spesi {{spent}} su {{available}} disponibili, {{percentUsed}}% (limite di {{limit}} − {{carried}} di sforamento dei periodi precedenti)',
  },
  'budget.exceeded.nothing_left': {
    title: 'Budget superato',
    message:
      'Il budget "{{budgetName}}" non aveva più nulla da spendere per {{period}}: {{carried}} di sforamento dei periodi precedenti sono stati riportati e hanno esaurito il limite di {{limit}}. Speso: {{spent}}',
  },
  'budget.warning.carried_in': {
    title: 'Avviso budget',
    message:
      'Il budget "{{budgetName}}" ha raggiunto il {{percentUsed}}% del disponibile per {{period}}: spesi {{spent}} su {{available}} disponibili (limite di {{limit}} + {{carried}} riportati dai periodi precedenti)',
  },
  'budget.warning.overspent_in': {
    title: 'Avviso budget',
    message:
      'Il budget "{{budgetName}}" ha raggiunto il {{percentUsed}}% del disponibile per {{period}}: spesi {{spent}} su {{available}} disponibili (limite di {{limit}} − {{carried}} di sforamento dei periodi precedenti)',
  },
  'goal.behind': {
    title: '«{{goal}}» non arriverà in tempo a questo ritmo',
    message:
      'Messi da parte al mese: {{pace}}, necessari: {{required}}. Previsione: {{forecast}}. Data obiettivo: {{dueDate}}.{{note}}',
  },
  'goal.stalled': {
    title: '«{{goal}}» non cresce',
    message:
      'Negli ultimi mesi completi ({{months}}) i risparmi non sono cresciuti. Necessari al mese: {{required}}. Data obiettivo: {{dueDate}}.{{note}}',
  },
  'goal.not_feasible': {
    title: '«{{goal}}»: la data non è realistica',
    message:
      'Necessari al mese: {{required}}, liberi dopo i budget: {{free}}. Data obiettivo: {{dueDate}}. Puoi spostare la data o ridurre l’importo.{{note}}',
  },
  'goal.overdue': {
    title: '«{{goal}}»: la data è passata',
    message: 'La data era {{dueDate}}. Ancora da risparmiare: {{remaining}}.',
  },
  'monthly.recap': {
    title: '{{month}}: il tuo mese in sintesi',
    message:
      'Entrate {{income}}, spese {{spent}}, saldo {{net}}. Cosa è cambiato di più: {{changes}}. Righe ancora in attesa in Review: {{waiting}}.',
  },
  'monthly.recap.plain': {
    title: '{{month}}: il tuo mese in sintesi',
    message:
      'Entrate {{income}}, spese {{spent}}, saldo {{net}}. Righe ancora in attesa in Review: {{waiting}}.',
  },
  'subscription.detected': {
    title: 'Abbonamenti rilevati',
    message: 'Pagamenti ricorrenti trovati: {{vendors}}',
  },
  'subscription.upcoming': {
    title: 'Addebiti abbonamento in arrivo',
    message: 'Presto in addebito: {{charges}}',
  },
  'subscription.upcoming.one': {
    title: 'Addebito abbonamento in arrivo',
    message: 'Presto in addebito: {{charges}}',
  },
  'tax.threshold.warning': {
    title: 'Soglia di registrazione fiscale',
    message:
      'Il fatturato ha raggiunto il {{percentUsed}}% della soglia di {{threshold}} {{currency}}',
  },
  'tax.threshold.reached': {
    title: 'Soglia di registrazione raggiunta',
    message: 'Il fatturato ha raggiunto la soglia di {{threshold}} {{currency}}',
  },
  'tax.deadline.vat': {
    title: 'Dichiarazione IVA ({{period}}) in scadenza',
    message: 'La dichiarazione IVA {{period}} ({{range}}) scade il {{dueDate}}.',
  },
  'tax.deadline.vat.overdue': {
    title: 'Dichiarazione IVA ({{period}}) scaduta',
    message: 'Scadeva il {{dueDate}} e non è stata presentata.',
  },
  'tax.deadline.income': {
    title: 'Dichiarazione dei redditi in scadenza',
    message: '{{returnName}} per {{taxYear}} scade il {{dueDate}}',
  },
  'tax.rates.official': {
    title: 'Le aliquote IVA ufficiali differiscono dalle tue',
    message:
      'Le aliquote IVA ufficiali ({{country}}) differiscono dalle tue. Controllale nelle impostazioni fiscali.',
  },
};

const sk: TranslationMap = {
  'rule.matched': {
    title: 'Uplatnilo sa pravidlo „{{rule}}“',
    message: '{{payee}}, {{amount}}, účet {{account}}',
  },
  'rule.matched.no_account': {
    title: 'Uplatnilo sa pravidlo „{{rule}}“',
    message: '{{payee}}, {{amount}}',
  },
  'rule.matched.more': {
    title: 'Uplatnilo sa pravidlo „{{rule}}“',
    message: 'Ďalšie nové riadky: {{count}}',
  },
  'subscription.price_changed': {
    title: 'Cena predplatného sa zmenila',
    message:
      '{{vendor}}: {{previous}} → {{current}} {{currency}} ({{delta}} za platbu, {{yearly}} ročne)',
  },
  'review.waiting': {
    title: 'Čakajú na kontrolu',
    message: '{{count}} položiek čaká v schránke na kontrolu',
  },
  'note.mentioned': {
    title: 'Spomenuli vás v poznámke',
    message: '{{actorName}} vás spomenul(a): {{excerpt}}',
  },
  'statement.uploaded': {
    title: 'Výpis nahraný',
    message: '{{actorName}} nahral(a) výpis "{{statementName}}"',
  },
  'import.committed': {
    title: 'Import dokončený',
    message: 'Transakcie importované používateľom {{actorName}}: {{transactionCount}}',
  },
  'category.created': {
    title: 'Kategória vytvorená',
    message: '{{actorName}} vytvoril(a) kategóriu "{{categoryName}}"',
  },
  'category.updated': {
    title: 'Kategória aktualizovaná',
    message: '{{actorName}} aktualizoval(a) kategóriu "{{categoryName}}"',
  },
  'category.deleted': {
    title: 'Kategória zmazaná',
    message: '{{actorName}} zmazal(a) kategóriu "{{categoryName}}"',
  },
  'member.invited': {
    title: 'Nový člen pozvaný',
    message: '{{actorName}} pozval(a) {{invitedEmail}}',
  },
  'member.joined': {
    title: 'Člen sa pripojil',
    message: '{{memberName}} sa pripojil(a) k workspace',
  },
  'data.deleted': { title: 'Údaje zmazané', message: '{{actorName}} zmazal(a) {{count}} záznamov' },
  'workspace.updated': {
    title: 'Nastavenia workspace aktualizované',
    message: '{{actorName}} aktualizoval(a) nastavenia workspace',
  },
  'parsing.error': { title: 'Chyba spracovania výpisu', message: 'Nepodarilo sa spracovať výpis' },
  'parsing.error.named': {
    title: 'Chyba spracovania výpisu',
    message: 'Nepodarilo sa spracovať výpis "{{statementName}}"',
  },
  'parsing.locked': {
    title: 'Výpis chránený heslom',
    message: 'Súbor výpisu je chránený heslom. Nahrajte kópiu bez hesla',
  },
  'parsing.locked.named': {
    title: 'Výpis chránený heslom',
    message: 'Súbor "{{statementName}}" je chránený heslom. Nahrajte kópiu bez hesla',
  },
  'parsing.damaged': {
    title: 'Súbor výpisu je poškodený',
    message: 'Súbor výpisu je poškodený a nedá sa prečítať. Stiahnite si ho znova z banky',
  },
  'parsing.damaged.named': {
    title: 'Súbor výpisu je poškodený',
    message:
      'Súbor "{{statementName}}" je poškodený a nedá sa prečítať. Stiahnite si ho znova z banky',
  },
  'parsing.unreadable': {
    title: 'Súbor výpisu sa tu nedá prečítať',
    message:
      'Súbor výpisu sa tu nedá prečítať. Otvorte ho v inom prehliadači PDF, napríklad vo Firefoxe, vytlačte ho do nového PDF a nahrajte ten',
  },
  'parsing.unreadable.named': {
    title: 'Súbor výpisu sa tu nedá prečítať',
    message:
      'Súbor "{{statementName}}" sa tu nedá prečítať. Otvorte ho v inom prehliadači PDF, napríklad vo Firefoxe, vytlačte ho do nového PDF a nahrajte ten',
  },
  'import.failed': { title: 'Import zlyhal', message: 'Import zlyhal' },
  'backup.failed': {
    title: 'Záloha zlyhala',
    message:
      'Plánovaná záloha „{{workspace}}“ zlyhala. Otvorte nastavenia zálohovania a pozrite sa prečo',
  },
  'import.failed.named': {
    title: 'Import zlyhal',
    message: 'Import výpisu "{{statementName}}" zlyhal',
  },
  'transactions.uncategorized': {
    title: 'Transakcie bez kategórie',
    message: '{{count}} transakcií vyžaduje kategorizáciu',
  },
  'receipt.uncategorized': {
    title: 'Doklad bez kategórie',
    message: 'Nájdený doklad bez kategórie',
  },
  'receipt.uncategorized.named': {
    title: 'Doklad bez kategórie',
    message: 'Doklad "{{receiptName}}" nemá kategóriu',
  },
  'payable.marked_paid': {
    title: 'Platba označená ako zaplatená',
    message: '{{vendor}} bol označený ako zaplatený',
  },
  'payable.overdue': {
    title: 'Platba po splatnosti',
    message: '{{vendor}}: {{amount}} bolo splatné {{dueDate}}',
  },
  'payable.due_soon': {
    title: 'Platba čoskoro splatná',
    message: '{{vendor}}: {{amount}} je splatné {{dueDate}}',
  },
  'budget.exceeded': {
    title: 'Rozpočet prekročený',
    message:
      'Rozpočet "{{budgetName}}" prekročil limit za {{period}}: minuté {{spent}} z {{limit}} ({{percentUsed}}%)',
  },
  'budget.exceeded.past': {
    title: 'Rozpočet bol prekročený',
    message: 'Rozpočet "{{budgetName}}" prekročil limit za {{period}}',
  },
  'budget.warning': {
    title: 'Upozornenie na rozpočet',
    message:
      'Rozpočet "{{budgetName}}" dosiahol {{percentUsed}}% limitu za {{period}}: minuté {{spent}} z {{limit}}',
  },
  'budget.exceeded.carried_in': {
    title: 'Rozpočet prekročený',
    message:
      'Rozpočet "{{budgetName}}" je za {{period}} prekročený: minuté {{spent}} z dostupných {{available}}, {{percentUsed}}% (limit {{limit}} + {{carried}} prenesené z predchádzajúcich období)',
  },
  'budget.exceeded.overspent_in': {
    title: 'Rozpočet prekročený',
    message:
      'Rozpočet "{{budgetName}}" je za {{period}} prekročený: minuté {{spent}} z dostupných {{available}}, {{percentUsed}}% (limit {{limit}} − {{carried}} prečerpania z predchádzajúcich období)',
  },
  'budget.exceeded.nothing_left': {
    title: 'Rozpočet prekročený',
    message:
      'V rozpočte "{{budgetName}}" na {{period}} nezostalo nič: prečerpanie {{carried}} z predchádzajúcich období sa prenieslo a vyčerpalo limit {{limit}}. Minuté: {{spent}}',
  },
  'budget.warning.carried_in': {
    title: 'Upozornenie na rozpočet',
    message:
      'Rozpočet "{{budgetName}}" dosiahol {{percentUsed}}% dostupnej sumy za {{period}}: minuté {{spent}} z dostupných {{available}} (limit {{limit}} + {{carried}} prenesené z predchádzajúcich období)',
  },
  'budget.warning.overspent_in': {
    title: 'Upozornenie na rozpočet',
    message:
      'Rozpočet "{{budgetName}}" dosiahol {{percentUsed}}% dostupnej sumy za {{period}}: minuté {{spent}} z dostupných {{available}} (limit {{limit}} − {{carried}} prečerpania z predchádzajúcich období)',
  },
  'goal.behind': {
    title: '„{{goal}}“ týmto tempom termín nestihne',
    message:
      'Odložené mesačne: {{pace}}, potrebné: {{required}}. Prognóza: {{forecast}}. Termín: {{dueDate}}.{{note}}',
  },
  'goal.stalled': {
    title: '„{{goal}}“ nerastie',
    message:
      'Za posledné celé mesiace ({{months}}) úspory nevzrástli. Potrebné mesačne: {{required}}. Termín: {{dueDate}}.{{note}}',
  },
  'goal.not_feasible': {
    title: '„{{goal}}“: termín nie je reálny',
    message:
      'Potrebné mesačne: {{required}}, voľné po rozpočtoch: {{free}}. Termín: {{dueDate}}. Môžete posunúť termín alebo znížiť cieľovú sumu.{{note}}',
  },
  'goal.overdue': {
    title: '„{{goal}}“: termín uplynul',
    message: 'Termín bol {{dueDate}}. Zostáva nasporiť: {{remaining}}.',
  },
  'monthly.recap': {
    title: '{{month}}: súhrn mesiaca',
    message:
      'Príjmy {{income}}, výdavky {{spent}}, bilancia {{net}}. Najviac sa zmenili: {{changes}}. Riadky stále čakajúce v Review: {{waiting}}.',
  },
  'monthly.recap.plain': {
    title: '{{month}}: súhrn mesiaca',
    message:
      'Príjmy {{income}}, výdavky {{spent}}, bilancia {{net}}. Riadky stále čakajúce v Review: {{waiting}}.',
  },
  'subscription.detected': {
    title: 'Zistené predplatné',
    message: 'Nájdené opakujúce sa platby: {{vendors}}',
  },
  'subscription.upcoming': {
    title: 'Nadchádzajúce platby predplatného',
    message: 'Čoskoro na úhradu: {{charges}}',
  },
  'subscription.upcoming.one': {
    title: 'Nadchádzajúca platba predplatného',
    message: 'Čoskoro na úhradu: {{charges}}',
  },
  'tax.threshold.warning': {
    title: 'Prah daňovej registrácie',
    message: 'Obrat dosiahol {{percentUsed}}% prahu registrácie ({{threshold}} {{currency}})',
  },
  'tax.threshold.reached': {
    title: 'Prah registrácie dosiahnutý',
    message: 'Obrat dosiahol prah registrácie {{threshold}} {{currency}}',
  },
  'tax.deadline.vat': {
    title: 'Priznanie k DPH za {{period}} je čoskoro splatné',
    message: 'Priznanie k DPH za {{period}} ({{range}}) je splatné {{dueDate}}.',
  },
  'tax.deadline.vat.overdue': {
    title: 'Priznanie k DPH za {{period}} po splatnosti',
    message: 'Bolo splatné {{dueDate}} a nie je podané.',
  },
  'tax.deadline.income': {
    title: 'Daňové priznanie k dani z príjmov je čoskoro splatné',
    message: '{{returnName}} za {{taxYear}} je splatné {{dueDate}}',
  },
  'tax.rates.official': {
    title: 'Oficiálne sadzby DPH sa líšia od vašich',
    message:
      'Oficiálne sadzby DPH ({{country}}) sa líšia od vašich. Skontrolujte ich v daňových nastaveniach.',
  },
};

const ja: TranslationMap = {
  'rule.matched': {
    title: 'ルール「{{rule}}」に一致しました',
    message: '{{payee}}、{{amount}}、口座 {{account}}',
  },
  'rule.matched.no_account': {
    title: 'ルール「{{rule}}」に一致しました',
    message: '{{payee}}、{{amount}}',
  },
  'rule.matched.more': {
    title: 'ルール「{{rule}}」に一致しました',
    message: 'ほかの新しい行：{{count}}',
  },
  'subscription.price_changed': {
    title: 'サブスク料金が変わりました',
    message:
      '{{vendor}}：{{previous}} → {{current}} {{currency}}（1 回あたり {{delta}}、年間 {{yearly}}）',
  },
  'review.waiting': {
    title: '確認待ちの項目',
    message: '{{count}} 件が確認用受信箱で待っています',
  },
  'note.mentioned': {
    title: 'メモであなたがメンションされました',
    message: '{{actorName}} があなたをメンションしました: {{excerpt}}',
  },
  'statement.uploaded': {
    title: '明細書がアップロードされました',
    message: '{{actorName}} が明細書 "{{statementName}}" をアップロードしました',
  },
  'import.committed': {
    title: 'インポート完了',
    message: '{{actorName}} がインポートを完了しました。追加された取引: {{transactionCount}}',
  },
  'category.created': {
    title: 'カテゴリが作成されました',
    message: '{{actorName}} がカテゴリ "{{categoryName}}" を作成しました',
  },
  'category.updated': {
    title: 'カテゴリが更新されました',
    message: '{{actorName}} がカテゴリ "{{categoryName}}" を更新しました',
  },
  'category.deleted': {
    title: 'カテゴリが削除されました',
    message: '{{actorName}} がカテゴリ "{{categoryName}}" を削除しました',
  },
  'member.invited': {
    title: '新しいメンバーが招待されました',
    message: '{{actorName}} が {{invitedEmail}} を招待しました',
  },
  'member.joined': {
    title: 'メンバーが参加しました',
    message: '{{memberName}} がワークスペースに参加しました',
  },
  'data.deleted': {
    title: 'データが削除されました',
    message: '{{actorName}} が {{count}} 件のレコードを削除しました',
  },
  'workspace.updated': {
    title: 'ワークスペース設定が更新されました',
    message: '{{actorName}} がワークスペース設定を更新しました',
  },
  'parsing.error': { title: '明細書の解析エラー', message: '明細書を処理できませんでした' },
  'parsing.error.named': {
    title: '明細書の解析エラー',
    message: '明細書 "{{statementName}}" を処理できませんでした',
  },
  'parsing.locked': {
    title: '明細書はパスワードで保護されています',
    message:
      '明細書のファイルはパスワードで保護されています。パスワードなしのコピーをアップロードしてください',
  },
  'parsing.locked.named': {
    title: '明細書はパスワードで保護されています',
    message:
      'ファイル "{{statementName}}" はパスワードで保護されています。パスワードなしのコピーをアップロードしてください',
  },
  'parsing.damaged': {
    title: '明細書のファイルが破損しています',
    message:
      '明細書のファイルが破損していて読み取れません。銀行からもう一度ダウンロードしてください',
  },
  'parsing.damaged.named': {
    title: '明細書のファイルが破損しています',
    message:
      'ファイル "{{statementName}}" は破損していて読み取れません。銀行からもう一度ダウンロードしてください',
  },
  'parsing.unreadable': {
    title: '明細書のファイルをここでは読み取れません',
    message:
      '明細書のファイルをここでは読み取れません。Firefox などの別の PDF ビューアで開き、新しい PDF として印刷して、それをアップロードしてください',
  },
  'parsing.unreadable.named': {
    title: '明細書のファイルをここでは読み取れません',
    message:
      'ファイル "{{statementName}}" をここでは読み取れません。Firefox などの別の PDF ビューアで開き、新しい PDF として印刷して、それをアップロードしてください',
  },
  'import.failed': { title: 'インポート失敗', message: 'インポートに失敗しました' },
  'backup.failed': {
    title: 'バックアップに失敗しました',
    message:
      '「{{workspace}}」の定期バックアップに失敗しました。バックアップ設定を開いて理由を確認してください',
  },
  'import.failed.named': {
    title: 'インポート失敗',
    message: '明細書 "{{statementName}}" のインポートに失敗しました',
  },
  'transactions.uncategorized': {
    title: '未分類の取引',
    message: '{{count}} 件の取引がカテゴリ分けを必要としています',
  },
  'receipt.uncategorized': {
    title: '未分類のレシート',
    message: '未分類のレシートが見つかりました',
  },
  'receipt.uncategorized.named': {
    title: '未分類のレシート',
    message: 'レシート "{{receiptName}}" にカテゴリがありません',
  },
  'payable.marked_paid': {
    title: '支払い済みとしてマーク',
    message: '{{vendor}} が支払い済みとしてマークされました',
  },
  'payable.overdue': {
    title: '支払い期限超過',
    message: '{{vendor}} への {{amount}} の支払期限は{{dueDate}}でした',
  },
  'payable.due_soon': {
    title: '支払い期限間近',
    message: '{{vendor}} への {{amount}} の支払期限は{{dueDate}}です',
  },
  'budget.exceeded': {
    title: '予算超過',
    message:
      '予算 "{{budgetName}}" が {{period}} の上限を超えました: {{limit}} のうち {{spent}} を使用 ({{percentUsed}}%)',
  },
  'budget.exceeded.past': {
    title: '予算を超えていました',
    message: '予算 "{{budgetName}}" は {{period}} に上限を超えました',
  },
  'budget.warning': {
    title: '予算警告',
    message:
      '予算 "{{budgetName}}" が {{period}} の上限の {{percentUsed}}% に達しました: {{limit}} のうち {{spent}} を使用',
  },
  'budget.exceeded.carried_in': {
    title: '予算超過',
    message:
      '予算 "{{budgetName}}" が {{period}} の利用可能額を超えました: 利用可能 {{available}} のうち {{spent}} を使用、{{percentUsed}}% (上限 {{limit}} + 以前の期間からの繰越 {{carried}})',
  },
  'budget.exceeded.overspent_in': {
    title: '予算超過',
    message:
      '予算 "{{budgetName}}" が {{period}} の利用可能額を超えました: 利用可能 {{available}} のうち {{spent}} を使用、{{percentUsed}}% (上限 {{limit}} − 以前の期間の超過 {{carried}})',
  },
  'budget.exceeded.nothing_left': {
    title: '予算超過',
    message:
      '予算 "{{budgetName}}" には {{period}} に使える残りがありませんでした: 以前の期間の超過 {{carried}} が繰り越され、上限 {{limit}} を使い切りました。使用額: {{spent}}',
  },
  'budget.warning.carried_in': {
    title: '予算警告',
    message:
      '予算 "{{budgetName}}" が {{period}} の利用可能額の {{percentUsed}}% に達しました: 利用可能 {{available}} のうち {{spent}} を使用 (上限 {{limit}} + 以前の期間からの繰越 {{carried}})',
  },
  'budget.warning.overspent_in': {
    title: '予算警告',
    message:
      '予算 "{{budgetName}}" が {{period}} の利用可能額の {{percentUsed}}% に達しました: 利用可能 {{available}} のうち {{spent}} を使用 (上限 {{limit}} − 以前の期間の超過 {{carried}})',
  },
  'goal.behind': {
    title: '「{{goal}}」：このペースでは期日に間に合いません',
    message:
      '毎月の積立：{{pace}}、必要額：{{required}}。達成見込み：{{forecast}}。目標日：{{dueDate}}。{{note}}',
  },
  'goal.stalled': {
    title: '「{{goal}}」が増えていません',
    message:
      '直近の完了した月（{{months}}）で貯蓄が増えていません。毎月の必要額：{{required}}。目標日：{{dueDate}}。{{note}}',
  },
  'goal.not_feasible': {
    title: '「{{goal}}」：期日が現実的ではありません',
    message:
      '毎月の必要額：{{required}}、予算を引いた残り：{{free}}。目標日：{{dueDate}}。期日を延ばすか、目標額を下げることができます。{{note}}',
  },
  'goal.overdue': {
    title: '「{{goal}}」：期日を過ぎました',
    message: '目標日：{{dueDate}}。残りの必要額：{{remaining}}。',
  },
  'monthly.recap': {
    title: '{{month}}：今月のまとめ',
    message:
      '収入 {{income}}，支出 {{spent}}，差引 {{net}}。 変化が大きい項目：{{changes}}。 Review で待機中の行：{{waiting}}。',
  },
  'monthly.recap.plain': {
    title: '{{month}}：今月のまとめ',
    message: '収入 {{income}}，支出 {{spent}}，差引 {{net}}。 Review で待機中の行：{{waiting}}。',
  },
  'subscription.detected': {
    title: 'サブスクリプション検出',
    message: '定期支払いが見つかりました：{{vendors}}',
  },
  'subscription.upcoming': {
    title: '今後のサブスクリプション請求',
    message: '{{charges}} の請求が近づいています',
  },
  'subscription.upcoming.one': {
    title: '今後のサブスクリプション請求',
    message: '{{charges}} の請求が近づいています',
  },
  'tax.threshold.warning': {
    title: '税務登録のしきい値',
    message: '売上が登録しきい値 {{threshold}} {{currency}} の {{percentUsed}}% に達しました',
  },
  'tax.threshold.reached': {
    title: '登録しきい値に到達',
    message: '売上が登録しきい値 {{threshold}} {{currency}} に達しました',
  },
  'tax.deadline.vat': {
    title: '{{period}}の消費税申告の期限が近づいています',
    message: '{{period}}（{{range}}）の消費税申告の期限は{{dueDate}}です。',
  },
  'tax.deadline.vat.overdue': {
    title: '{{period}}の消費税申告が期限超過',
    message: '期限は{{dueDate}}でしたが、まだ提出されていません。',
  },
  'tax.deadline.income': {
    title: '所得税の確定申告の期限が近づいています',
    message: '{{returnName}}（{{taxYear}}）の申告期限は {{dueDate}} です',
  },
  'tax.rates.official': {
    title: '公式の付加価値税率がお使いの税率と異なります',
    message:
      '{{country}}の公式の付加価値税率がお使いの税率と異なります。税設定で確認してください。',
  },
};

const ko: TranslationMap = {
  'rule.matched': {
    title: '규칙 “{{rule}}”에 해당했습니다',
    message: '{{payee}}, {{amount}}, 계좌 {{account}}',
  },
  'rule.matched.no_account': {
    title: '규칙 “{{rule}}”에 해당했습니다',
    message: '{{payee}}, {{amount}}',
  },
  'rule.matched.more': {
    title: '규칙 “{{rule}}”에 해당했습니다',
    message: '추가 새 행: {{count}}',
  },
  'subscription.price_changed': {
    title: '구독 가격 변경',
    message:
      '{{vendor}}: {{previous}} → {{current}} {{currency}} (결제당 {{delta}}, 연간 {{yearly}})',
  },
  'review.waiting': {
    title: '검토 대기 항목',
    message: '{{count}}개 항목이 검토함에서 기다리고 있습니다',
  },
  'note.mentioned': {
    title: '메모에서 회원님이 언급되었습니다',
    message: '{{actorName}}님이 회원님을 언급했습니다: {{excerpt}}',
  },
  'statement.uploaded': {
    title: '명세서 업로드됨',
    message: '{{actorName}}님이 명세서 "{{statementName}}"을(를) 업로드했습니다',
  },
  'import.committed': {
    title: '가져오기 완료',
    message: '{{actorName}}님이 가져오기를 마쳤습니다. 추가된 거래: {{transactionCount}}',
  },
  'category.created': {
    title: '카테고리 생성됨',
    message: '{{actorName}}님이 카테고리 "{{categoryName}}"을(를) 생성했습니다',
  },
  'category.updated': {
    title: '카테고리 업데이트됨',
    message: '{{actorName}}님이 카테고리 "{{categoryName}}"을(를) 업데이트했습니다',
  },
  'category.deleted': {
    title: '카테고리 삭제됨',
    message: '{{actorName}}님이 카테고리 "{{categoryName}}"을(를) 삭제했습니다',
  },
  'member.invited': {
    title: '새 멤버 초대됨',
    message: '{{actorName}}님이 {{invitedEmail}}을(를) 초대했습니다',
  },
  'member.joined': {
    title: '멤버 참여',
    message: '{{memberName}}님이 워크스페이스에 참여했습니다',
  },
  'data.deleted': {
    title: '데이터 삭제됨',
    message: '{{actorName}}님이 {{count}}개의 레코드를 삭제했습니다',
  },
  'workspace.updated': {
    title: '워크스페이스 설정 업데이트됨',
    message: '{{actorName}}님이 워크스페이스 설정을 업데이트했습니다',
  },
  'parsing.error': { title: '명세서 분석 오류', message: '명세서를 처리할 수 없습니다' },
  'parsing.error.named': {
    title: '명세서 분석 오류',
    message: '명세서 "{{statementName}}"을(를) 처리할 수 없습니다',
  },
  'parsing.locked': {
    title: '명세서가 비밀번호로 보호됨',
    message: '명세서 파일이 비밀번호로 보호되어 있습니다. 비밀번호 없는 사본을 업로드하세요',
  },
  'parsing.locked.named': {
    title: '명세서가 비밀번호로 보호됨',
    message:
      '파일 "{{statementName}}"은(는) 비밀번호로 보호되어 있습니다. 비밀번호 없는 사본을 업로드하세요',
  },
  'parsing.damaged': {
    title: '명세서 파일이 손상됨',
    message: '명세서 파일이 손상되어 읽을 수 없습니다. 은행에서 다시 다운로드하세요',
  },
  'parsing.damaged.named': {
    title: '명세서 파일이 손상됨',
    message: '"{{statementName}}" 파일이 손상되어 읽을 수 없습니다. 은행에서 다시 다운로드하세요',
  },
  'parsing.unreadable': {
    title: '여기서 명세서 파일을 읽을 수 없음',
    message:
      '여기서 명세서 파일을 읽을 수 없습니다. Firefox 같은 다른 PDF 뷰어에서 열어 새 PDF로 인쇄한 뒤 그 파일을 업로드하세요',
  },
  'parsing.unreadable.named': {
    title: '여기서 명세서 파일을 읽을 수 없음',
    message:
      '여기서 "{{statementName}}" 파일을 읽을 수 없습니다. Firefox 같은 다른 PDF 뷰어에서 열어 새 PDF로 인쇄한 뒤 그 파일을 업로드하세요',
  },
  'import.failed': { title: '가져오기 실패', message: '가져오기에 실패했습니다' },
  'backup.failed': {
    title: '백업 실패',
    message: '"{{workspace}}"의 예약된 백업이 실패했습니다. 백업 설정을 열어 이유를 확인하세요',
  },
  'import.failed.named': {
    title: '가져오기 실패',
    message: '명세서 "{{statementName}}" 가져오기에 실패했습니다',
  },
  'transactions.uncategorized': {
    title: '미분류 거래',
    message: '{{count}}건의 거래가 분류를 기다리고 있습니다',
  },
  'receipt.uncategorized': { title: '미분류 영수증', message: '미분류 영수증이 발견되었습니다' },
  'receipt.uncategorized.named': {
    title: '미분류 영수증',
    message: '영수증 "{{receiptName}}"에 카테고리가 없습니다',
  },
  'payable.marked_paid': {
    title: '결제 완료로 표시됨',
    message: '{{vendor}}이(가) 결제 완료로 표시되었습니다',
  },
  'payable.overdue': {
    title: '결제 연체',
    message: '{{vendor}}에 대한 {{amount}}의 기한은 {{dueDate}}였습니다',
  },
  'payable.due_soon': {
    title: '결제 기한 임박',
    message: '{{vendor}}에 대한 {{amount}}의 기한은 {{dueDate}}입니다',
  },
  'budget.exceeded': {
    title: '예산 초과',
    message:
      '예산 "{{budgetName}}"이(가) {{period}} 한도를 초과했습니다: {{limit}} 중 {{spent}} 지출 ({{percentUsed}}%)',
  },
  'budget.exceeded.past': {
    title: '예산을 초과했습니다',
    message: '예산 "{{budgetName}}"이(가) {{period}}에 한도를 초과했습니다',
  },
  'budget.warning': {
    title: '예산 경고',
    message:
      '예산 "{{budgetName}}"이(가) {{period}} 한도의 {{percentUsed}}%에 도달했습니다: {{limit}} 중 {{spent}} 지출',
  },
  'budget.exceeded.carried_in': {
    title: '예산 초과',
    message:
      '예산 "{{budgetName}}"이(가) {{period}} 사용 가능 금액을 초과했습니다: 사용 가능 {{available}} 중 {{spent}} 지출, {{percentUsed}}% (한도 {{limit}} + 이전 기간에서 이월된 {{carried}})',
  },
  'budget.exceeded.overspent_in': {
    title: '예산 초과',
    message:
      '예산 "{{budgetName}}"이(가) {{period}} 사용 가능 금액을 초과했습니다: 사용 가능 {{available}} 중 {{spent}} 지출, {{percentUsed}}% (한도 {{limit}} − 이전 기간 초과 지출 {{carried}})',
  },
  'budget.exceeded.nothing_left': {
    title: '예산 초과',
    message:
      '예산 "{{budgetName}}"에는 {{period}}에 쓸 금액이 남지 않았습니다: 이전 기간의 초과 지출 {{carried}}이(가) 이월되어 한도 {{limit}}을(를) 모두 소진했습니다. 지출: {{spent}}',
  },
  'budget.warning.carried_in': {
    title: '예산 경고',
    message:
      '예산 "{{budgetName}}"이(가) {{period}} 사용 가능 금액의 {{percentUsed}}%에 도달했습니다: 사용 가능 {{available}} 중 {{spent}} 지출 (한도 {{limit}} + 이전 기간에서 이월된 {{carried}})',
  },
  'budget.warning.overspent_in': {
    title: '예산 경고',
    message:
      '예산 "{{budgetName}}"이(가) {{period}} 사용 가능 금액의 {{percentUsed}}%에 도달했습니다: 사용 가능 {{available}} 중 {{spent}} 지출 (한도 {{limit}} − 이전 기간 초과 지출 {{carried}})',
  },
  'goal.behind': {
    title: '‘{{goal}}’: 이 속도로는 기한을 맞출 수 없습니다',
    message:
      '월 저축액: {{pace}}, 필요 금액: {{required}}. 예상 달성: {{forecast}}. 목표일: {{dueDate}}.{{note}}',
  },
  'goal.stalled': {
    title: '‘{{goal}}’: 저축이 늘지 않고 있습니다',
    message:
      '최근 완료된 달({{months}}) 동안 저축이 늘지 않았습니다. 월 필요 금액: {{required}}. 목표일: {{dueDate}}.{{note}}',
  },
  'goal.not_feasible': {
    title: '‘{{goal}}’: 기한이 현실적이지 않습니다',
    message:
      '월 필요 금액: {{required}}, 예산 제외 후 여유: {{free}}. 목표일: {{dueDate}}. 기한을 미루거나 목표 금액을 낮출 수 있습니다.{{note}}',
  },
  'goal.overdue': {
    title: '‘{{goal}}’: 목표일이 지났습니다',
    message: '목표일: {{dueDate}}. 남은 금액: {{remaining}}.',
  },
  'monthly.recap': {
    title: '{{month}}: 이달의 요약',
    message:
      '수입 {{income}}, 지출 {{spent}}, 순액 {{net}}. 가장 많이 달라진 항목: {{changes}}. Review에서 대기 중인 행: {{waiting}}.',
  },
  'monthly.recap.plain': {
    title: '{{month}}: 이달의 요약',
    message: '수입 {{income}}, 지출 {{spent}}, 순액 {{net}}. Review에서 대기 중인 행: {{waiting}}.',
  },
  'subscription.detected': { title: '구독 감지됨', message: '정기 결제 발견: {{vendors}}' },
  'subscription.upcoming': {
    title: '예정된 구독 결제',
    message: '{{charges}} 결제가 곧 예정되어 있습니다',
  },
  'subscription.upcoming.one': {
    title: '예정된 구독 결제',
    message: '{{charges}} 결제가 곧 예정되어 있습니다',
  },
  'tax.threshold.warning': {
    title: '세무 등록 기준액',
    message: '매출이 등록 기준액 {{threshold}} {{currency}}의 {{percentUsed}}%에 도달했습니다',
  },
  'tax.threshold.reached': {
    title: '등록 기준액 도달',
    message: '매출이 등록 기준액 {{threshold}} {{currency}}에 도달했습니다',
  },
  'tax.deadline.vat': {
    title: '{{period}} 부가가치세 신고 기한 임박',
    message: '{{period}} 부가가치세 신고({{range}}) 기한은 {{dueDate}}입니다.',
  },
  'tax.deadline.vat.overdue': {
    title: '{{period}} 부가가치세 신고 기한 초과',
    message: '기한은 {{dueDate}}였으며 아직 제출되지 않았습니다.',
  },
  'tax.deadline.income': {
    title: '소득세 신고 기한 임박',
    message: '{{returnName}} ({{taxYear}})의 신고 기한은 {{dueDate}}입니다',
  },
  'tax.rates.official': {
    title: '공식 부가가치세율이 설정과 다릅니다',
    message: '{{country}}의 공식 부가가치세율이 설정과 다릅니다. 세금 설정에서 확인하세요.',
  },
};

const hi: TranslationMap = {
  'rule.matched': {
    title: 'नियम “{{rule}}” लागू हुआ',
    message: '{{payee}}, {{amount}}, खाता {{account}}',
  },
  'rule.matched.no_account': {
    title: 'नियम “{{rule}}” लागू हुआ',
    message: '{{payee}}, {{amount}}',
  },
  'rule.matched.more': {
    title: 'नियम “{{rule}}” लागू हुआ',
    message: 'और नई पंक्तियाँ: {{count}}',
  },
  'subscription.price_changed': {
    title: 'सदस्यता मूल्य बदला',
    message:
      '{{vendor}}: {{previous}} → {{current}} {{currency}} (प्रति शुल्क {{delta}}, सालाना {{yearly}})',
  },
  'review.waiting': {
    title: 'समीक्षा की प्रतीक्षा',
    message: '{{count}} आइटम समीक्षा इनबॉक्स में प्रतीक्षा कर रहे हैं',
  },
  'note.mentioned': {
    title: 'एक नोट में आपका उल्लेख किया गया',
    message: '{{actorName}} ने आपका उल्लेख किया: {{excerpt}}',
  },
  'statement.uploaded': {
    title: 'स्टेटमेंट अपलोड किया गया',
    message: '{{actorName}} ने स्टेटमेंट "{{statementName}}" अपलोड किया',
  },
  'import.committed': {
    title: 'आयात पूर्ण',
    message: '{{actorName}} द्वारा आयात किए गए लेनदेन: {{transactionCount}}',
  },
  'category.created': {
    title: 'श्रेणी बनाई गई',
    message: '{{actorName}} ने श्रेणी "{{categoryName}}" बनाई',
  },
  'category.updated': {
    title: 'श्रेणी अपडेट की गई',
    message: '{{actorName}} ने श्रेणी "{{categoryName}}" अपडेट की',
  },
  'category.deleted': {
    title: 'श्रेणी हटाई गई',
    message: '{{actorName}} ने श्रेणी "{{categoryName}}" हटाई',
  },
  'member.invited': {
    title: 'नया सदस्य आमंत्रित',
    message: '{{actorName}} ने {{invitedEmail}} को आमंत्रित किया',
  },
  'member.joined': { title: 'सदस्य शामिल हुआ', message: '{{memberName}} वर्कस्पेस में शामिल हुए' },
  'data.deleted': { title: 'डेटा हटाया गया', message: '{{actorName}} ने {{count}} रिकॉर्ड हटाए' },
  'workspace.updated': {
    title: 'वर्कस्पेस सेटिंग्स अपडेट',
    message: '{{actorName}} ने वर्कस्पेस सेटिंग्स अपडेट कीं',
  },
  'parsing.error': { title: 'स्टेटमेंट पार्सिंग त्रुटि', message: 'स्टेटमेंट प्रोसेस नहीं किया जा सका' },
  'parsing.error.named': {
    title: 'स्टेटमेंट पार्सिंग त्रुटि',
    message: 'स्टेटमेंट "{{statementName}}" प्रोसेस नहीं किया जा सका',
  },
  'parsing.locked': {
    title: 'स्टेटमेंट पासवर्ड से सुरक्षित है',
    message: 'स्टेटमेंट फ़ाइल पासवर्ड से सुरक्षित है। बिना पासवर्ड की प्रति अपलोड करें',
  },
  'parsing.locked.named': {
    title: 'स्टेटमेंट पासवर्ड से सुरक्षित है',
    message: 'फ़ाइल "{{statementName}}" पासवर्ड से सुरक्षित है। बिना पासवर्ड की प्रति अपलोड करें',
  },
  'parsing.damaged': {
    title: 'स्टेटमेंट फ़ाइल खराब है',
    message: 'स्टेटमेंट फ़ाइल खराब है और पढ़ी नहीं जा सकती। इसे अपने बैंक से फिर से डाउनलोड करें',
  },
  'parsing.damaged.named': {
    title: 'स्टेटमेंट फ़ाइल खराब है',
    message: 'फ़ाइल "{{statementName}}" खराब है और पढ़ी नहीं जा सकती। इसे अपने बैंक से फिर से डाउनलोड करें',
  },
  'parsing.unreadable': {
    title: 'स्टेटमेंट फ़ाइल यहाँ पढ़ी नहीं जा सकती',
    message:
      'स्टेटमेंट फ़ाइल यहाँ पढ़ी नहीं जा सकती। इसे किसी दूसरे PDF व्यूअर, जैसे Firefox, में खोलें, नई PDF के रूप में प्रिंट करें और वही अपलोड करें',
  },
  'parsing.unreadable.named': {
    title: 'स्टेटमेंट फ़ाइल यहाँ पढ़ी नहीं जा सकती',
    message:
      'फ़ाइल "{{statementName}}" यहाँ पढ़ी नहीं जा सकती। इसे किसी दूसरे PDF व्यूअर, जैसे Firefox, में खोलें, नई PDF के रूप में प्रिंट करें और वही अपलोड करें',
  },
  'import.failed': { title: 'आयात विफल', message: 'आयात विफल हो गया' },
  'backup.failed': {
    title: 'बैकअप विफल',
    message: '"{{workspace}}" का निर्धारित बैकअप विफल रहा। कारण देखने के लिए बैकअप सेटिंग्स खोलें',
  },
  'import.failed.named': {
    title: 'आयात विफल',
    message: 'स्टेटमेंट "{{statementName}}" का आयात विफल हो गया',
  },
  'transactions.uncategorized': {
    title: 'बिना श्रेणी के लेनदेन',
    message: '{{count}} लेनदेन को श्रेणी की आवश्यकता है',
  },
  'receipt.uncategorized': { title: 'बिना श्रेणी की रसीद', message: 'बिना श्रेणी की रसीद मिली' },
  'receipt.uncategorized.named': {
    title: 'बिना श्रेणी की रसीद',
    message: 'रसीद "{{receiptName}}" की कोई श्रेणी नहीं है',
  },
  'payable.marked_paid': {
    title: 'भुगतान को भुगतान के रूप में चिह्नित किया गया',
    message: '{{vendor}} को भुगतान के रूप में चिह्नित किया गया',
  },
  'payable.overdue': {
    title: 'भुगतान अतिदेय',
    message: '{{vendor}} को {{amount}} का भुगतान {{dueDate}} को देय था',
  },
  'payable.due_soon': {
    title: 'भुगतान जल्द देय',
    message: '{{vendor}} को {{amount}} का भुगतान {{dueDate}} को देय है',
  },
  'budget.exceeded': {
    title: 'बजट पार',
    message:
      'बजट "{{budgetName}}" ने {{period}} की सीमा पार कर ली: {{limit}} में से {{spent}} खर्च ({{percentUsed}}%)',
  },
  'budget.exceeded.past': {
    title: 'बजट पार हो गया था',
    message: 'बजट "{{budgetName}}" ने {{period}} में सीमा पार की',
  },
  'budget.warning': {
    title: 'बजट चेतावनी',
    message:
      'बजट "{{budgetName}}" {{period}} की सीमा के {{percentUsed}}% तक पहुंच गया: {{limit}} में से {{spent}} खर्च',
  },
  'budget.exceeded.carried_in': {
    title: 'बजट पार',
    message:
      'बजट "{{budgetName}}" {{period}} में पार हो गया: उपलब्ध {{available}} में से {{spent}} खर्च, {{percentUsed}}% ({{limit}} सीमा + पिछली अवधियों से आगे लाए गए {{carried}})',
  },
  'budget.exceeded.overspent_in': {
    title: 'बजट पार',
    message:
      'बजट "{{budgetName}}" {{period}} में पार हो गया: उपलब्ध {{available}} में से {{spent}} खर्च, {{percentUsed}}% ({{limit}} सीमा − पिछली अवधियों का {{carried}} अधिक खर्च)',
  },
  'budget.exceeded.nothing_left': {
    title: 'बजट पार',
    message:
      'बजट "{{budgetName}}" में {{period}} के लिए कुछ नहीं बचा: पिछली अवधियों का {{carried}} अधिक खर्च आगे लाया गया और पूरी {{limit}} सीमा खा गया। खर्च: {{spent}}',
  },
  'budget.warning.carried_in': {
    title: 'बजट चेतावनी',
    message:
      'बजट "{{budgetName}}" {{period}} की उपलब्ध राशि के {{percentUsed}}% तक पहुंच गया: उपलब्ध {{available}} में से {{spent}} खर्च ({{limit}} सीमा + पिछली अवधियों से आगे लाए गए {{carried}})',
  },
  'budget.warning.overspent_in': {
    title: 'बजट चेतावनी',
    message:
      'बजट "{{budgetName}}" {{period}} की उपलब्ध राशि के {{percentUsed}}% तक पहुंच गया: उपलब्ध {{available}} में से {{spent}} खर्च ({{limit}} सीमा − पिछली अवधियों का {{carried}} अधिक खर्च)',
  },
  'goal.behind': {
    title: '“{{goal}}” इस गति से तारीख तक पूरा नहीं होगा',
    message:
      'हर महीने बचत: {{pace}}, ज़रूरत: {{required}}। अनुमान: {{forecast}}। लक्ष्य तारीख: {{dueDate}}।{{note}}',
  },
  'goal.stalled': {
    title: '“{{goal}}” में बढ़ोतरी नहीं हो रही',
    message:
      'पिछले पूरे महीनों ({{months}}) में बचत नहीं बढ़ी। हर महीने ज़रूरत: {{required}}। लक्ष्य तारीख: {{dueDate}}।{{note}}',
  },
  'goal.not_feasible': {
    title: '“{{goal}}”: तारीख व्यावहारिक नहीं है',
    message:
      'हर महीने ज़रूरत: {{required}}, बजट के बाद बची राशि: {{free}}। लक्ष्य तारीख: {{dueDate}}। आप तारीख आगे बढ़ा सकते हैं या लक्ष्य राशि घटा सकते हैं।{{note}}',
  },
  'goal.overdue': {
    title: '“{{goal}}”: तारीख निकल गई',
    message: 'लक्ष्य तारीख थी: {{dueDate}}। अभी बचाना बाकी: {{remaining}}।',
  },
  'monthly.recap': {
    title: '{{month}}: आपका महीना एक नज़र में',
    message:
      'आय {{income}}, खर्च {{spent}}, शुद्ध {{net}}. सबसे ज़्यादा बदले: {{changes}}. Review में अभी इंतज़ार कर रही पंक्तियाँ: {{waiting}}.',
  },
  'monthly.recap.plain': {
    title: '{{month}}: आपका महीना एक नज़र में',
    message:
      'आय {{income}}, खर्च {{spent}}, शुद्ध {{net}}. Review में अभी इंतज़ार कर रही पंक्तियाँ: {{waiting}}.',
  },
  'subscription.detected': {
    title: 'सदस्यताएं पता चलीं',
    message: 'नियमित भुगतान पाए गए: {{vendors}}',
  },
  'subscription.upcoming': {
    title: 'आगामी सदस्यता शुल्क',
    message: 'जल्द देय: {{charges}}',
  },
  'subscription.upcoming.one': {
    title: 'आगामी सदस्यता शुल्क',
    message: 'जल्द देय: {{charges}}',
  },
  'tax.threshold.warning': {
    title: 'कर पंजीकरण सीमा',
    message: 'कारोबार {{threshold}} {{currency}} पंजीकरण सीमा के {{percentUsed}}% तक पहुंच गया',
  },
  'tax.threshold.reached': {
    title: 'पंजीकरण सीमा तक पहुंच गया',
    message: 'कारोबार {{threshold}} {{currency}} की पंजीकरण सीमा तक पहुंच गया',
  },
  'tax.deadline.vat': {
    title: 'वैट रिटर्न ({{period}}) जल्द देय',
    message: 'वैट रिटर्न {{period}} ({{range}}) {{dueDate}} को देय है।',
  },
  'tax.deadline.vat.overdue': {
    title: 'वैट रिटर्न ({{period}}) अतिदेय',
    message: '{{dueDate}} को देय था और दाखिल नहीं किया गया है।',
  },
  'tax.deadline.income': {
    title: 'आयकर रिटर्न जल्द देय',
    message: '{{returnName}} ({{taxYear}}) {{dueDate}} को देय है',
  },
  'tax.rates.official': {
    title: 'आधिकारिक वैट दरें आपकी दरों से अलग हैं',
    message: '{{country}} की आधिकारिक वैट दरें आपकी दरों से अलग हैं। इन्हें टैक्स सेटिंग्स में जाँचें।',
  },
};

const nl: TranslationMap = {
  'rule.matched': {
    title: 'Regel ‘{{rule}}’ is toegepast',
    message: '{{payee}}, {{amount}}, rekening {{account}}',
  },
  'rule.matched.no_account': {
    title: 'Regel ‘{{rule}}’ is toegepast',
    message: '{{payee}}, {{amount}}',
  },
  'rule.matched.more': {
    title: 'Regel ‘{{rule}}’ is toegepast',
    message: 'Meer nieuwe regels: {{count}}',
  },
  'subscription.price_changed': {
    title: 'Abonnementsprijs gewijzigd',
    message:
      '{{vendor}}: {{previous}} → {{current}} {{currency}} ({{delta}} per afschrijving, {{yearly}} per jaar)',
  },
  'review.waiting': {
    title: 'Wachten op beoordeling',
    message: '{{count}} items wachten in het beoordelingspostvak',
  },
  'note.mentioned': {
    title: 'Je bent genoemd in een notitie',
    message: '{{actorName}} heeft je genoemd: {{excerpt}}',
  },
  'statement.uploaded': {
    title: 'Afschrift geüpload',
    message: '{{actorName}} heeft afschrift "{{statementName}}" geüpload',
  },
  'import.committed': {
    title: 'Import voltooid',
    message: 'Transacties geïmporteerd door {{actorName}}: {{transactionCount}}',
  },
  'category.created': {
    title: 'Categorie aangemaakt',
    message: '{{actorName}} heeft categorie "{{categoryName}}" aangemaakt',
  },
  'category.updated': {
    title: 'Categorie bijgewerkt',
    message: '{{actorName}} heeft categorie "{{categoryName}}" bijgewerkt',
  },
  'category.deleted': {
    title: 'Categorie verwijderd',
    message: '{{actorName}} heeft categorie "{{categoryName}}" verwijderd',
  },
  'member.invited': {
    title: 'Nieuw lid uitgenodigd',
    message: '{{actorName}} heeft {{invitedEmail}} uitgenodigd',
  },
  'member.joined': {
    title: 'Lid toegetreden',
    message: '{{memberName}} is toegetreden tot de workspace',
  },
  'data.deleted': {
    title: 'Gegevens verwijderd',
    message: '{{actorName}} heeft {{count}} records verwijderd',
  },
  'workspace.updated': {
    title: 'Workspace-instellingen bijgewerkt',
    message: '{{actorName}} heeft de workspace-instellingen bijgewerkt',
  },
  'parsing.error': {
    title: 'Fout bij verwerken afschrift',
    message: 'Het afschrift kon niet worden verwerkt',
  },
  'parsing.error.named': {
    title: 'Fout bij verwerken afschrift',
    message: 'Het afschrift "{{statementName}}" kon niet worden verwerkt',
  },
  'parsing.locked': {
    title: 'Afschrift beveiligd met wachtwoord',
    message:
      'Het afschriftbestand is beveiligd met een wachtwoord. Upload een kopie zonder wachtwoord',
  },
  'parsing.locked.named': {
    title: 'Afschrift beveiligd met wachtwoord',
    message:
      'Het bestand "{{statementName}}" is beveiligd met een wachtwoord. Upload een kopie zonder wachtwoord',
  },
  'parsing.damaged': {
    title: 'Bestand van afschrift beschadigd',
    message:
      'Het bestand van het afschrift is beschadigd en kan niet worden gelezen. Download het opnieuw bij je bank',
  },
  'parsing.damaged.named': {
    title: 'Bestand van afschrift beschadigd',
    message:
      'Het bestand "{{statementName}}" is beschadigd en kan niet worden gelezen. Download het opnieuw bij je bank',
  },
  'parsing.unreadable': {
    title: 'Bestand van afschrift hier niet leesbaar',
    message:
      'Het bestand van het afschrift kan hier niet worden gelezen. Open het in een andere pdf-viewer, zoals Firefox, druk het af naar een nieuwe pdf en upload die',
  },
  'parsing.unreadable.named': {
    title: 'Bestand van afschrift hier niet leesbaar',
    message:
      'Het bestand "{{statementName}}" kan hier niet worden gelezen. Open het in een andere pdf-viewer, zoals Firefox, druk het af naar een nieuwe pdf en upload die',
  },
  'import.failed': { title: 'Import mislukt', message: 'De import is mislukt' },
  'backup.failed': {
    title: 'Back-up mislukt',
    message:
      'De geplande back-up van "{{workspace}}" is mislukt. Open de back-upinstellingen om te zien waarom',
  },
  'import.failed.named': {
    title: 'Import mislukt',
    message: 'De import van afschrift "{{statementName}}" is mislukt',
  },
  'transactions.uncategorized': {
    title: 'Ongecategoriseerde transacties',
    message: '{{count}} transacties moeten worden gecategoriseerd',
  },
  'receipt.uncategorized': {
    title: 'Ongecategoriseerd bonnetje',
    message: 'Er is een bonnetje zonder categorie gevonden',
  },
  'receipt.uncategorized.named': {
    title: 'Ongecategoriseerd bonnetje',
    message: 'Bonnetje "{{receiptName}}" heeft geen categorie',
  },
  'payable.marked_paid': {
    title: 'Betaling als betaald gemarkeerd',
    message: '{{vendor}} is als betaald gemarkeerd',
  },
  'payable.overdue': {
    title: 'Betaling achterstallig',
    message: '{{amount}} aan {{vendor}} moest uiterlijk {{dueDate}} betaald zijn',
  },
  'payable.due_soon': {
    title: 'Betaling binnenkort verschuldigd',
    message: '{{amount}} aan {{vendor}} moet uiterlijk {{dueDate}} betaald zijn',
  },
  'budget.exceeded': {
    title: 'Budget overschreden',
    message:
      'Budget "{{budgetName}}" heeft de limiet voor {{period}} overschreden: {{spent}} van {{limit}} uitgegeven ({{percentUsed}}%)',
  },
  'budget.exceeded.past': {
    title: 'Budget overschreden',
    message: 'Budget "{{budgetName}}" ging over de limiet in {{period}}',
  },
  'budget.warning': {
    title: 'Budgetwaarschuwing',
    message:
      'Budget "{{budgetName}}" heeft {{percentUsed}}% van de limiet voor {{period}} bereikt: {{spent}} van {{limit}} uitgegeven',
  },
  'budget.exceeded.carried_in': {
    title: 'Budget overschreden',
    message:
      'Budget "{{budgetName}}" is overschreden voor {{period}}: {{spent}} uitgegeven van {{available}} beschikbaar, {{percentUsed}}% (limiet {{limit}} + {{carried}} overgedragen uit eerdere periodes)',
  },
  'budget.exceeded.overspent_in': {
    title: 'Budget overschreden',
    message:
      'Budget "{{budgetName}}" is overschreden voor {{period}}: {{spent}} uitgegeven van {{available}} beschikbaar, {{percentUsed}}% (limiet {{limit}} − {{carried}} overschrijding uit eerdere periodes)',
  },
  'budget.exceeded.nothing_left': {
    title: 'Budget overschreden',
    message:
      'Budget "{{budgetName}}" had voor {{period}} niets meer te besteden: {{carried}} overschrijding uit eerdere periodes is overgedragen en heeft de limiet van {{limit}} opgebruikt. Uitgegeven: {{spent}}',
  },
  'budget.warning.carried_in': {
    title: 'Budgetwaarschuwing',
    message:
      'Budget "{{budgetName}}" heeft {{percentUsed}}% van het beschikbare voor {{period}} bereikt: {{spent}} uitgegeven van {{available}} beschikbaar (limiet {{limit}} + {{carried}} overgedragen uit eerdere periodes)',
  },
  'budget.warning.overspent_in': {
    title: 'Budgetwaarschuwing',
    message:
      'Budget "{{budgetName}}" heeft {{percentUsed}}% van het beschikbare voor {{period}} bereikt: {{spent}} uitgegeven van {{available}} beschikbaar (limiet {{limit}} − {{carried}} overschrijding uit eerdere periodes)',
  },
  'goal.behind': {
    title: '“{{goal}}” haalt in dit tempo de datum niet',
    message:
      'Per maand opzijgezet: {{pace}}, nodig: {{required}}. Prognose: {{forecast}}. Streefdatum: {{dueDate}}.{{note}}',
  },
  'goal.stalled': {
    title: '“{{goal}}” groeit niet',
    message:
      'In de laatste volledige maanden ({{months}}) is het spaargeld niet gegroeid. Nodig per maand: {{required}}. Streefdatum: {{dueDate}}.{{note}}',
  },
  'goal.not_feasible': {
    title: '“{{goal}}”: de datum is niet realistisch',
    message:
      'Nodig per maand: {{required}}, vrij na budgetten: {{free}}. Streefdatum: {{dueDate}}. Je kunt de datum verschuiven of het doelbedrag verlagen.{{note}}',
  },
  'goal.overdue': {
    title: '“{{goal}}”: de datum is voorbij',
    message: 'De datum was {{dueDate}}. Nog te sparen: {{remaining}}.',
  },
  'monthly.recap': {
    title: '{{month}}: je maand in het kort',
    message:
      'Inkomen {{income}}, uitgaven {{spent}}, saldo {{net}}. Meest veranderd: {{changes}}. Regels die nog in Review wachten: {{waiting}}.',
  },
  'monthly.recap.plain': {
    title: '{{month}}: je maand in het kort',
    message:
      'Inkomen {{income}}, uitgaven {{spent}}, saldo {{net}}. Regels die nog in Review wachten: {{waiting}}.',
  },
  'subscription.detected': {
    title: 'Abonnementen gedetecteerd',
    message: 'Terugkerende betalingen gevonden: {{vendors}}',
  },
  'subscription.upcoming': {
    title: 'Aankomende abonnementskosten',
    message: '{{charges}} worden binnenkort afgeschreven',
  },
  'subscription.upcoming.one': {
    title: 'Aankomende abonnementskosten',
    message: '{{charges}} wordt binnenkort afgeschreven',
  },
  'tax.threshold.warning': {
    title: 'Drempel voor btw-registratie',
    message:
      'De omzet heeft {{percentUsed}}% van de registratiedrempel van {{threshold}} {{currency}} bereikt',
  },
  'tax.threshold.reached': {
    title: 'Registratiedrempel bereikt',
    message: 'De omzet heeft de registratiedrempel van {{threshold}} {{currency}} bereikt',
  },
  'tax.deadline.vat': {
    title: 'Btw-aangifte {{period}} binnenkort verschuldigd',
    message: 'Btw-aangifte {{period}} ({{range}}) moet uiterlijk {{dueDate}} binnen zijn.',
  },
  'tax.deadline.vat.overdue': {
    title: 'Btw-aangifte {{period}} te laat',
    message: 'Moest uiterlijk {{dueDate}} binnen zijn en is niet ingediend.',
  },
  'tax.deadline.income': {
    title: 'Aangifte inkomstenbelasting binnenkort verschuldigd',
    message: '{{returnName}} voor {{taxYear}} is verschuldigd op {{dueDate}}',
  },
  'tax.rates.official': {
    title: 'Officiële btw-tarieven wijken af van de uwe',
    message:
      'De officiële btw-tarieven voor {{country}} wijken af van de uwe. Controleer ze in de belastinginstellingen.',
  },
};

const sv: TranslationMap = {
  'rule.matched': {
    title: 'Regeln ”{{rule}}” slog till',
    message: '{{payee}}, {{amount}}, konto {{account}}',
  },
  'rule.matched.no_account': {
    title: 'Regeln ”{{rule}}” slog till',
    message: '{{payee}}, {{amount}}',
  },
  'rule.matched.more': {
    title: 'Regeln ”{{rule}}” slog till',
    message: 'Fler nya rader: {{count}}',
  },
  'subscription.price_changed': {
    title: 'Prenumerationspris ändrat',
    message:
      '{{vendor}}: {{previous}} → {{current}} {{currency}} ({{delta}} per debitering, {{yearly}} per år)',
  },
  'review.waiting': {
    title: 'Väntar på granskning',
    message: '{{count}} poster väntar i granskningsinkorgen',
  },
  'note.mentioned': {
    title: 'Du nämndes i en anteckning',
    message: '{{actorName}} nämnde dig: {{excerpt}}',
  },
  'statement.uploaded': {
    title: 'Kontoutdrag uppladdat',
    message: '{{actorName}} laddade upp kontoutdraget "{{statementName}}"',
  },
  'import.committed': {
    title: 'Import slutförd',
    message: 'Transaktioner importerade av {{actorName}}: {{transactionCount}}',
  },
  'category.created': {
    title: 'Kategori skapad',
    message: '{{actorName}} skapade kategorin "{{categoryName}}"',
  },
  'category.updated': {
    title: 'Kategori uppdaterad',
    message: '{{actorName}} uppdaterade kategorin "{{categoryName}}"',
  },
  'category.deleted': {
    title: 'Kategori borttagen',
    message: '{{actorName}} tog bort kategorin "{{categoryName}}"',
  },
  'member.invited': {
    title: 'Ny medlem inbjuden',
    message: '{{actorName}} bjöd in {{invitedEmail}}',
  },
  'member.joined': { title: 'Medlem gick med', message: '{{memberName}} gick med i workspace' },
  'data.deleted': { title: 'Data borttagen', message: '{{actorName}} tog bort {{count}} poster' },
  'workspace.updated': {
    title: 'Workspace-inställningar uppdaterade',
    message: '{{actorName}} uppdaterade workspace-inställningarna',
  },
  'parsing.error': {
    title: 'Fel vid analys av kontoutdrag',
    message: 'Kontoutdraget kunde inte bearbetas',
  },
  'parsing.error.named': {
    title: 'Fel vid analys av kontoutdrag',
    message: 'Kontoutdraget "{{statementName}}" kunde inte bearbetas',
  },
  'parsing.locked': {
    title: 'Kontoutdraget är lösenordsskyddat',
    message: 'Filen med kontoutdraget är lösenordsskyddad. Ladda upp en kopia utan lösenord',
  },
  'parsing.locked.named': {
    title: 'Kontoutdraget är lösenordsskyddat',
    message: 'Filen "{{statementName}}" är lösenordsskyddad. Ladda upp en kopia utan lösenord',
  },
  'parsing.damaged': {
    title: 'Kontoutdragets fil är skadad',
    message: 'Kontoutdragets fil är skadad och kan inte läsas. Ladda ner den igen från din bank',
  },
  'parsing.damaged.named': {
    title: 'Kontoutdragets fil är skadad',
    message:
      'Filen "{{statementName}}" är skadad och kan inte läsas. Ladda ner den igen från din bank',
  },
  'parsing.unreadable': {
    title: 'Kontoutdragets fil kan inte läsas här',
    message:
      'Kontoutdragets fil kan inte läsas här. Öppna den i en annan PDF-läsare, till exempel Firefox, skriv ut den till en ny PDF och ladda upp den',
  },
  'parsing.unreadable.named': {
    title: 'Kontoutdragets fil kan inte läsas här',
    message:
      'Filen "{{statementName}}" kan inte läsas här. Öppna den i en annan PDF-läsare, till exempel Firefox, skriv ut den till en ny PDF och ladda upp den',
  },
  'import.failed': { title: 'Import misslyckades', message: 'Importen misslyckades' },
  'backup.failed': {
    title: 'Säkerhetskopiering misslyckades',
    message:
      'Den schemalagda säkerhetskopieringen av "{{workspace}}" misslyckades. Öppna inställningarna för säkerhetskopiering för att se varför',
  },
  'import.failed.named': {
    title: 'Import misslyckades',
    message: 'Importen av kontoutdraget "{{statementName}}" misslyckades',
  },
  'transactions.uncategorized': {
    title: 'Okategoriserade transaktioner',
    message: '{{count}} transaktioner behöver kategoriseras',
  },
  'receipt.uncategorized': {
    title: 'Okategoriserat kvitto',
    message: 'Ett kvitto utan kategori hittades',
  },
  'receipt.uncategorized.named': {
    title: 'Okategoriserat kvitto',
    message: 'Kvittot "{{receiptName}}" saknar kategori',
  },
  'payable.marked_paid': {
    title: 'Betalning markerad som betald',
    message: '{{vendor}} har markerats som betald',
  },
  'payable.overdue': {
    title: 'Betalning förfallen',
    message: '{{amount}} till {{vendor}} skulle betalas senast {{dueDate}}',
  },
  'payable.due_soon': {
    title: 'Betalning snart förfallen',
    message: '{{amount}} till {{vendor}} ska betalas senast {{dueDate}}',
  },
  'budget.exceeded': {
    title: 'Budget överskriden',
    message:
      'Budgeten "{{budgetName}}" har överskridit gränsen för {{period}}: {{spent}} av {{limit}} spenderat ({{percentUsed}}%)',
  },
  'budget.exceeded.past': {
    title: 'Budgeten överskreds',
    message: 'Budgeten "{{budgetName}}" gick över sin gräns för {{period}}',
  },
  'budget.warning': {
    title: 'Budgetvarning',
    message:
      'Budgeten "{{budgetName}}" har nått {{percentUsed}}% av gränsen för {{period}}: {{spent}} av {{limit}} spenderat',
  },
  'budget.exceeded.carried_in': {
    title: 'Budget överskriden',
    message:
      'Budgeten "{{budgetName}}" är överskriden för {{period}}: {{spent}} spenderat av {{available}} tillgängligt, {{percentUsed}}% (gräns {{limit}} + {{carried}} överfört från tidigare perioder)',
  },
  'budget.exceeded.overspent_in': {
    title: 'Budget överskriden',
    message:
      'Budgeten "{{budgetName}}" är överskriden för {{period}}: {{spent}} spenderat av {{available}} tillgängligt, {{percentUsed}}% (gräns {{limit}} − {{carried}} överskridet under tidigare perioder)',
  },
  'budget.exceeded.nothing_left': {
    title: 'Budget överskriden',
    message:
      'Budgeten "{{budgetName}}" hade inget kvar att spendera för {{period}}: {{carried}} som överskridits under tidigare perioder fördes över och åt upp gränsen på {{limit}}. Spenderat: {{spent}}',
  },
  'budget.warning.carried_in': {
    title: 'Budgetvarning',
    message:
      'Budgeten "{{budgetName}}" har nått {{percentUsed}}% av det tillgängliga för {{period}}: {{spent}} spenderat av {{available}} tillgängligt (gräns {{limit}} + {{carried}} överfört från tidigare perioder)',
  },
  'budget.warning.overspent_in': {
    title: 'Budgetvarning',
    message:
      'Budgeten "{{budgetName}}" har nått {{percentUsed}}% av det tillgängliga för {{period}}: {{spent}} spenderat av {{available}} tillgängligt (gräns {{limit}} − {{carried}} överskridet under tidigare perioder)',
  },
  'goal.behind': {
    title: '”{{goal}}” hinner inte till sitt datum i den här takten',
    message:
      'Sparat per månad: {{pace}}, behövs: {{required}}. Prognos: {{forecast}}. Måldatum: {{dueDate}}.{{note}}',
  },
  'goal.stalled': {
    title: '”{{goal}}” växer inte',
    message:
      'Sparandet har inte vuxit under de senaste hela månaderna ({{months}}). Behövs per månad: {{required}}. Måldatum: {{dueDate}}.{{note}}',
  },
  'goal.not_feasible': {
    title: '”{{goal}}”: datumet är inte realistiskt',
    message:
      'Behövs per månad: {{required}}, ledigt efter budgetar: {{free}}. Måldatum: {{dueDate}}. Du kan flytta datumet eller sänka målbeloppet.{{note}}',
  },
  'goal.overdue': {
    title: '”{{goal}}”: datumet har passerat',
    message: 'Datumet var {{dueDate}}. Kvar att spara: {{remaining}}.',
  },
  'monthly.recap': {
    title: '{{month}}: din månad i korthet',
    message:
      'Inkomster {{income}}, utgifter {{spent}}, netto {{net}}. Mest förändrat: {{changes}}. Rader som fortfarande väntar i Review: {{waiting}}.',
  },
  'monthly.recap.plain': {
    title: '{{month}}: din månad i korthet',
    message:
      'Inkomster {{income}}, utgifter {{spent}}, netto {{net}}. Rader som fortfarande väntar i Review: {{waiting}}.',
  },
  'subscription.detected': {
    title: 'Prenumerationer upptäckta',
    message: 'Återkommande betalningar hittades: {{vendors}}',
  },
  'subscription.upcoming': {
    title: 'Kommande prenumerationsavgifter',
    message: '{{charges}} dras snart',
  },
  'subscription.upcoming.one': {
    title: 'Kommande prenumerationsavgift',
    message: '{{charges}} dras snart',
  },
  'tax.threshold.warning': {
    title: 'Tröskel för skatteregistrering',
    message:
      'Omsättningen har nått {{percentUsed}}% av registreringströskeln på {{threshold}} {{currency}}',
  },
  'tax.threshold.reached': {
    title: 'Registreringströskeln nådd',
    message: 'Omsättningen har nått registreringströskeln på {{threshold}} {{currency}}',
  },
  'tax.deadline.vat': {
    title: 'Momsdeklaration för {{period}} förfaller snart',
    message: 'Momsdeklarationen för {{period}} ({{range}}) ska lämnas senast {{dueDate}}.',
  },
  'tax.deadline.vat.overdue': {
    title: 'Momsdeklaration för {{period}} försenad',
    message: 'Skulle lämnas senast {{dueDate}} och är inte inlämnad.',
  },
  'tax.deadline.income': {
    title: 'Inkomstdeklaration snart förfallen',
    message: '{{returnName}} för {{taxYear}} förfaller {{dueDate}}',
  },
  'tax.rates.official': {
    title: 'Officiella momssatser skiljer sig från dina',
    message:
      'De officiella momssatserna för {{country}} skiljer sig från dina. Kontrollera dem i skatteinställningarna.',
  },
};

const vi: TranslationMap = {
  'rule.matched': {
    title: 'Quy tắc “{{rule}}” đã khớp',
    message: '{{payee}}, {{amount}}, tài khoản {{account}}',
  },
  'rule.matched.no_account': {
    title: 'Quy tắc “{{rule}}” đã khớp',
    message: '{{payee}}, {{amount}}',
  },
  'rule.matched.more': {
    title: 'Quy tắc “{{rule}}” đã khớp',
    message: 'Thêm dòng mới: {{count}}',
  },
  'subscription.price_changed': {
    title: 'Giá đăng ký thay đổi',
    message:
      '{{vendor}}: {{previous}} → {{current}} {{currency}} ({{delta}} mỗi lần, {{yearly}} mỗi năm)',
  },
  'review.waiting': {
    title: 'Đang chờ xem xét',
    message: '{{count}} mục đang chờ trong hộp thư xem xét',
  },
  'note.mentioned': {
    title: 'Bạn được nhắc đến trong một ghi chú',
    message: '{{actorName}} đã nhắc đến bạn: {{excerpt}}',
  },
  'statement.uploaded': {
    title: 'Sao kê đã tải lên',
    message: '{{actorName}} đã tải lên sao kê "{{statementName}}"',
  },
  'import.committed': {
    title: 'Nhập hoàn tất',
    message: '{{actorName}} đã hoàn tất một lần nhập. Giao dịch được thêm: {{transactionCount}}',
  },
  'category.created': {
    title: 'Danh mục đã tạo',
    message: '{{actorName}} đã tạo danh mục "{{categoryName}}"',
  },
  'category.updated': {
    title: 'Danh mục đã cập nhật',
    message: '{{actorName}} đã cập nhật danh mục "{{categoryName}}"',
  },
  'category.deleted': {
    title: 'Danh mục đã xóa',
    message: '{{actorName}} đã xóa danh mục "{{categoryName}}"',
  },
  'member.invited': {
    title: 'Thành viên mới được mời',
    message: '{{actorName}} đã mời {{invitedEmail}}',
  },
  'member.joined': {
    title: 'Thành viên đã tham gia',
    message: '{{memberName}} đã tham gia workspace',
  },
  'data.deleted': { title: 'Dữ liệu đã xóa', message: '{{actorName}} đã xóa {{count}} bản ghi' },
  'workspace.updated': {
    title: 'Cài đặt workspace đã cập nhật',
    message: '{{actorName}} đã cập nhật cài đặt workspace',
  },
  'parsing.error': { title: 'Lỗi phân tích sao kê', message: 'Không thể xử lý sao kê' },
  'parsing.error.named': {
    title: 'Lỗi phân tích sao kê',
    message: 'Không thể xử lý sao kê "{{statementName}}"',
  },
  'parsing.locked': {
    title: 'Sao kê được bảo vệ bằng mật khẩu',
    message: 'Tệp sao kê được bảo vệ bằng mật khẩu. Hãy tải lên bản sao không có mật khẩu',
  },
  'parsing.locked.named': {
    title: 'Sao kê được bảo vệ bằng mật khẩu',
    message:
      'Tệp "{{statementName}}" được bảo vệ bằng mật khẩu. Hãy tải lên bản sao không có mật khẩu',
  },
  'parsing.damaged': {
    title: 'Tệp sao kê bị hỏng',
    message: 'Tệp sao kê bị hỏng và không thể đọc được. Hãy tải lại từ ngân hàng của bạn',
  },
  'parsing.damaged.named': {
    title: 'Tệp sao kê bị hỏng',
    message:
      'Tệp "{{statementName}}" bị hỏng và không thể đọc được. Hãy tải lại từ ngân hàng của bạn',
  },
  'parsing.unreadable': {
    title: 'Không thể đọc tệp sao kê tại đây',
    message:
      'Không thể đọc tệp sao kê tại đây. Hãy mở tệp trong một trình xem PDF khác, chẳng hạn Firefox, in ra một tệp PDF mới rồi tải tệp đó lên',
  },
  'parsing.unreadable.named': {
    title: 'Không thể đọc tệp sao kê tại đây',
    message:
      'Không thể đọc tệp "{{statementName}}" tại đây. Hãy mở tệp trong một trình xem PDF khác, chẳng hạn Firefox, in ra một tệp PDF mới rồi tải tệp đó lên',
  },
  'import.failed': { title: 'Nhập thất bại', message: 'Quá trình nhập đã thất bại' },
  'backup.failed': {
    title: 'Sao lưu thất bại',
    message:
      'Bản sao lưu theo lịch của "{{workspace}}" đã thất bại. Mở cài đặt sao lưu để xem lý do',
  },
  'import.failed.named': {
    title: 'Nhập thất bại',
    message: 'Nhập sao kê "{{statementName}}" đã thất bại',
  },
  'transactions.uncategorized': {
    title: 'Giao dịch chưa phân loại',
    message: '{{count}} giao dịch cần được phân loại',
  },
  'receipt.uncategorized': {
    title: 'Hóa đơn chưa phân loại',
    message: 'Tìm thấy hóa đơn chưa phân loại',
  },
  'receipt.uncategorized.named': {
    title: 'Hóa đơn chưa phân loại',
    message: 'Hóa đơn "{{receiptName}}" chưa có danh mục',
  },
  'payable.marked_paid': {
    title: 'Thanh toán đã được đánh dấu',
    message: '{{vendor}} đã được đánh dấu là đã thanh toán',
  },
  'payable.overdue': {
    title: 'Thanh toán quá hạn',
    message: '{{amount}} cho {{vendor}} đã đến hạn vào {{dueDate}}',
  },
  'payable.due_soon': {
    title: 'Thanh toán sắp đến hạn',
    message: '{{amount}} cho {{vendor}} đến hạn vào {{dueDate}}',
  },
  'budget.exceeded': {
    title: 'Vượt ngân sách',
    message:
      'Ngân sách "{{budgetName}}" đã vượt giới hạn {{period}}: đã chi {{spent}} trên {{limit}} ({{percentUsed}}%)',
  },
  'budget.exceeded.past': {
    title: 'Ngân sách đã bị vượt',
    message: 'Ngân sách "{{budgetName}}" đã vượt giới hạn trong {{period}}',
  },
  'budget.warning': {
    title: 'Cảnh báo ngân sách',
    message:
      'Ngân sách "{{budgetName}}" đã đạt {{percentUsed}}% giới hạn {{period}}: đã chi {{spent}} trên {{limit}}',
  },
  'budget.exceeded.carried_in': {
    title: 'Vượt ngân sách',
    message:
      'Ngân sách "{{budgetName}}" đã vượt trong {{period}}: đã chi {{spent}} trên {{available}} khả dụng, {{percentUsed}}% (giới hạn {{limit}} + {{carried}} chuyển sang từ các kỳ trước)',
  },
  'budget.exceeded.overspent_in': {
    title: 'Vượt ngân sách',
    message:
      'Ngân sách "{{budgetName}}" đã vượt trong {{period}}: đã chi {{spent}} trên {{available}} khả dụng, {{percentUsed}}% (giới hạn {{limit}} − {{carried}} chi vượt ở các kỳ trước)',
  },
  'budget.exceeded.nothing_left': {
    title: 'Vượt ngân sách',
    message:
      'Ngân sách "{{budgetName}}" không còn gì để chi trong {{period}}: khoản chi vượt {{carried}} ở các kỳ trước đã được chuyển sang và dùng hết giới hạn {{limit}}. Đã chi: {{spent}}',
  },
  'budget.warning.carried_in': {
    title: 'Cảnh báo ngân sách',
    message:
      'Ngân sách "{{budgetName}}" đã đạt {{percentUsed}}% số tiền khả dụng trong {{period}}: đã chi {{spent}} trên {{available}} khả dụng (giới hạn {{limit}} + {{carried}} chuyển sang từ các kỳ trước)',
  },
  'budget.warning.overspent_in': {
    title: 'Cảnh báo ngân sách',
    message:
      'Ngân sách "{{budgetName}}" đã đạt {{percentUsed}}% số tiền khả dụng trong {{period}}: đã chi {{spent}} trên {{available}} khả dụng (giới hạn {{limit}} − {{carried}} chi vượt ở các kỳ trước)',
  },
  'goal.behind': {
    title: '“{{goal}}” sẽ không kịp hạn với nhịp này',
    message:
      'Để dành mỗi tháng: {{pace}}, cần: {{required}}. Dự báo: {{forecast}}. Ngày mục tiêu: {{dueDate}}.{{note}}',
  },
  'goal.stalled': {
    title: '“{{goal}}” không tăng',
    message:
      'Khoản tiết kiệm không tăng trong các tháng trọn vẹn gần đây ({{months}}). Cần mỗi tháng: {{required}}. Ngày mục tiêu: {{dueDate}}.{{note}}',
  },
  'goal.not_feasible': {
    title: '“{{goal}}”: thời hạn không thực tế',
    message:
      'Cần mỗi tháng: {{required}}, còn lại sau ngân sách: {{free}}. Ngày mục tiêu: {{dueDate}}. Bạn có thể lùi ngày hoặc giảm số tiền mục tiêu.{{note}}',
  },
  'goal.overdue': {
    title: '“{{goal}}”: đã quá hạn',
    message: 'Ngày mục tiêu là {{dueDate}}. Còn phải để dành: {{remaining}}.',
  },
  'monthly.recap': {
    title: '{{month}}: tổng kết tháng',
    message:
      'Thu nhập {{income}}, chi tiêu {{spent}}, ròng {{net}}. Thay đổi nhiều nhất: {{changes}}. Dòng còn chờ trong Review: {{waiting}}.',
  },
  'monthly.recap.plain': {
    title: '{{month}}: tổng kết tháng',
    message:
      'Thu nhập {{income}}, chi tiêu {{spent}}, ròng {{net}}. Dòng còn chờ trong Review: {{waiting}}.',
  },
  'subscription.detected': {
    title: 'Phát hiện đăng ký',
    message: 'Tìm thấy thanh toán định kỳ: {{vendors}}',
  },
  'subscription.upcoming': {
    title: 'Phí đăng ký sắp tới',
    message: 'Sắp bị trừ tiền: {{charges}}',
  },
  'subscription.upcoming.one': {
    title: 'Phí đăng ký sắp tới',
    message: 'Sắp bị trừ tiền: {{charges}}',
  },
  'tax.threshold.warning': {
    title: 'Ngưỡng đăng ký thuế',
    message: 'Doanh thu đã đạt {{percentUsed}}% ngưỡng đăng ký {{threshold}} {{currency}}',
  },
  'tax.threshold.reached': {
    title: 'Đã đạt ngưỡng đăng ký',
    message: 'Doanh thu đã đạt ngưỡng đăng ký {{threshold}} {{currency}}',
  },
  'tax.deadline.vat': {
    title: 'Tờ khai thuế VAT {{period}} sắp đến hạn',
    message: 'Tờ khai thuế VAT {{period}} ({{range}}) đến hạn vào {{dueDate}}.',
  },
  'tax.deadline.vat.overdue': {
    title: 'Tờ khai thuế VAT {{period}} quá hạn',
    message: 'Đã đến hạn vào {{dueDate}} và chưa được nộp.',
  },
  'tax.deadline.income': {
    title: 'Tờ khai thuế thu nhập sắp đến hạn',
    message: '{{returnName}} cho {{taxYear}} đến hạn vào {{dueDate}}',
  },
  'tax.rates.official': {
    title: 'Thuế suất VAT chính thức khác với của bạn',
    message:
      'Thuế suất VAT chính thức của {{country}} khác với của bạn. Hãy kiểm tra trong cài đặt thuế.',
  },
};

const id: TranslationMap = {
  'rule.matched': {
    title: 'Aturan “{{rule}}” cocok',
    message: '{{payee}}, {{amount}}, rekening {{account}}',
  },
  'rule.matched.no_account': {
    title: 'Aturan “{{rule}}” cocok',
    message: '{{payee}}, {{amount}}',
  },
  'rule.matched.more': {
    title: 'Aturan “{{rule}}” cocok',
    message: 'Baris baru lainnya: {{count}}',
  },
  'subscription.price_changed': {
    title: 'Harga langganan berubah',
    message:
      '{{vendor}}: {{previous}} → {{current}} {{currency}} ({{delta}} per tagihan, {{yearly}} per tahun)',
  },
  'review.waiting': {
    title: 'Menunggu peninjauan',
    message: '{{count}} item menunggu di kotak masuk peninjauan',
  },
  'note.mentioned': {
    title: 'Anda disebut dalam sebuah catatan',
    message: '{{actorName}} menyebut Anda: {{excerpt}}',
  },
  'statement.uploaded': {
    title: 'Laporan diunggah',
    message: '{{actorName}} mengunggah laporan "{{statementName}}"',
  },
  'import.committed': {
    title: 'Impor selesai',
    message: '{{actorName}} menyelesaikan impor. Transaksi yang ditambahkan: {{transactionCount}}',
  },
  'category.created': {
    title: 'Kategori dibuat',
    message: '{{actorName}} membuat kategori "{{categoryName}}"',
  },
  'category.updated': {
    title: 'Kategori diperbarui',
    message: '{{actorName}} memperbarui kategori "{{categoryName}}"',
  },
  'category.deleted': {
    title: 'Kategori dihapus',
    message: '{{actorName}} menghapus kategori "{{categoryName}}"',
  },
  'member.invited': {
    title: 'Anggota baru diundang',
    message: '{{actorName}} mengundang {{invitedEmail}}',
  },
  'member.joined': { title: 'Anggota bergabung', message: '{{memberName}} bergabung ke workspace' },
  'data.deleted': { title: 'Data dihapus', message: '{{actorName}} menghapus {{count}} catatan' },
  'workspace.updated': {
    title: 'Pengaturan workspace diperbarui',
    message: '{{actorName}} memperbarui pengaturan workspace',
  },
  'parsing.error': { title: 'Kesalahan parsing laporan', message: 'Gagal memproses laporan' },
  'parsing.error.named': {
    title: 'Kesalahan parsing laporan',
    message: 'Gagal memproses laporan "{{statementName}}"',
  },
  'parsing.locked': {
    title: 'Laporan dilindungi kata sandi',
    message: 'Berkas laporan dilindungi kata sandi. Unggah salinan tanpa kata sandi',
  },
  'parsing.locked.named': {
    title: 'Laporan dilindungi kata sandi',
    message: 'Berkas "{{statementName}}" dilindungi kata sandi. Unggah salinan tanpa kata sandi',
  },
  'parsing.damaged': {
    title: 'Berkas laporan rusak',
    message: 'Berkas laporan rusak dan tidak dapat dibaca. Unduh lagi dari bank Anda',
  },
  'parsing.damaged.named': {
    title: 'Berkas laporan rusak',
    message: 'Berkas "{{statementName}}" rusak dan tidak dapat dibaca. Unduh lagi dari bank Anda',
  },
  'parsing.unreadable': {
    title: 'Berkas laporan tidak dapat dibaca di sini',
    message:
      'Berkas laporan tidak dapat dibaca di sini. Buka di penampil PDF lain, seperti Firefox, cetak ke PDF baru, lalu unggah berkas itu',
  },
  'parsing.unreadable.named': {
    title: 'Berkas laporan tidak dapat dibaca di sini',
    message:
      'Berkas "{{statementName}}" tidak dapat dibaca di sini. Buka di penampil PDF lain, seperti Firefox, cetak ke PDF baru, lalu unggah berkas itu',
  },
  'import.failed': { title: 'Impor gagal', message: 'Impor gagal' },
  'backup.failed': {
    title: 'Pencadangan gagal',
    message:
      'Pencadangan terjadwal "{{workspace}}" gagal. Buka pengaturan pencadangan untuk melihat alasannya',
  },
  'import.failed.named': {
    title: 'Impor gagal',
    message: 'Impor laporan "{{statementName}}" gagal',
  },
  'transactions.uncategorized': {
    title: 'Transaksi tanpa kategori',
    message: '{{count}} transaksi perlu dikategorikan',
  },
  'receipt.uncategorized': {
    title: 'Kwitansi tanpa kategori',
    message: 'Ditemukan kwitansi tanpa kategori',
  },
  'receipt.uncategorized.named': {
    title: 'Kwitansi tanpa kategori',
    message: 'Kwitansi "{{receiptName}}" tidak memiliki kategori',
  },
  'payable.marked_paid': {
    title: 'Tagihan ditandai lunas',
    message: '{{vendor}} ditandai sebagai lunas',
  },
  'payable.overdue': {
    title: 'Tagihan terlambat',
    message: '{{amount}} untuk {{vendor}} sudah jatuh tempo pada {{dueDate}}',
  },
  'payable.due_soon': {
    title: 'Tagihan segera jatuh tempo',
    message: '{{amount}} untuk {{vendor}} jatuh tempo pada {{dueDate}}',
  },
  'budget.exceeded': {
    title: 'Anggaran terlampaui',
    message:
      'Anggaran "{{budgetName}}" telah melampaui batas {{period}}: {{spent}} dari {{limit}} terpakai ({{percentUsed}}%)',
  },
  'budget.exceeded.past': {
    title: 'Anggaran terlampaui',
    message: 'Anggaran "{{budgetName}}" melampaui batas untuk {{period}}',
  },
  'budget.warning': {
    title: 'Peringatan anggaran',
    message:
      'Anggaran "{{budgetName}}" telah mencapai {{percentUsed}}% batas {{period}}: {{spent}} dari {{limit}} terpakai',
  },
  'budget.exceeded.carried_in': {
    title: 'Anggaran terlampaui',
    message:
      'Anggaran "{{budgetName}}" terlampaui untuk {{period}}: {{spent}} terpakai dari {{available}} yang tersedia, {{percentUsed}}% (batas {{limit}} + {{carried}} dibawa dari periode sebelumnya)',
  },
  'budget.exceeded.overspent_in': {
    title: 'Anggaran terlampaui',
    message:
      'Anggaran "{{budgetName}}" terlampaui untuk {{period}}: {{spent}} terpakai dari {{available}} yang tersedia, {{percentUsed}}% (batas {{limit}} − kelebihan belanja {{carried}} dari periode sebelumnya)',
  },
  'budget.exceeded.nothing_left': {
    title: 'Anggaran terlampaui',
    message:
      'Anggaran "{{budgetName}}" tidak punya sisa untuk {{period}}: kelebihan belanja {{carried}} dari periode sebelumnya dibawa masuk dan menghabiskan batas {{limit}}. Terpakai: {{spent}}',
  },
  'budget.warning.carried_in': {
    title: 'Peringatan anggaran',
    message:
      'Anggaran "{{budgetName}}" telah mencapai {{percentUsed}}% dari yang tersedia untuk {{period}}: {{spent}} terpakai dari {{available}} yang tersedia (batas {{limit}} + {{carried}} dibawa dari periode sebelumnya)',
  },
  'budget.warning.overspent_in': {
    title: 'Peringatan anggaran',
    message:
      'Anggaran "{{budgetName}}" telah mencapai {{percentUsed}}% dari yang tersedia untuk {{period}}: {{spent}} terpakai dari {{available}} yang tersedia (batas {{limit}} − kelebihan belanja {{carried}} dari periode sebelumnya)',
  },
  'goal.behind': {
    title: '“{{goal}}” tidak akan tercapai tepat waktu dengan laju ini',
    message:
      'Disisihkan per bulan: {{pace}}, diperlukan: {{required}}. Perkiraan: {{forecast}}. Tanggal target: {{dueDate}}.{{note}}',
  },
  'goal.stalled': {
    title: '“{{goal}}” tidak bertambah',
    message:
      'Tabungan tidak bertambah selama bulan penuh terakhir ({{months}}). Diperlukan per bulan: {{required}}. Tanggal target: {{dueDate}}.{{note}}',
  },
  'goal.not_feasible': {
    title: '“{{goal}}”: tanggalnya tidak realistis',
    message:
      'Diperlukan per bulan: {{required}}, sisa setelah anggaran: {{free}}. Tanggal target: {{dueDate}}. Anda bisa memundurkan tanggal atau menurunkan jumlah target.{{note}}',
  },
  'goal.overdue': {
    title: '“{{goal}}”: tanggalnya sudah lewat',
    message: 'Tanggal target: {{dueDate}}. Masih perlu ditabung: {{remaining}}.',
  },
  'monthly.recap': {
    title: '{{month}}: ringkasan bulan Anda',
    message:
      'Pemasukan {{income}}, pengeluaran {{spent}}, bersih {{net}}. Paling berubah: {{changes}}. Baris yang masih menunggu di Review: {{waiting}}.',
  },
  'monthly.recap.plain': {
    title: '{{month}}: ringkasan bulan Anda',
    message:
      'Pemasukan {{income}}, pengeluaran {{spent}}, bersih {{net}}. Baris yang masih menunggu di Review: {{waiting}}.',
  },
  'subscription.detected': {
    title: 'Langganan terdeteksi',
    message: 'Pembayaran berulang ditemukan: {{vendors}}',
  },
  'subscription.upcoming': {
    title: 'Tagihan langganan mendatang',
    message: 'Segera ditagih: {{charges}}',
  },
  'subscription.upcoming.one': {
    title: 'Tagihan langganan mendatang',
    message: 'Segera ditagih: {{charges}}',
  },
  'tax.threshold.warning': {
    title: 'Ambang pendaftaran pajak',
    message:
      'Omzet telah mencapai {{percentUsed}}% dari ambang pendaftaran {{threshold}} {{currency}}',
  },
  'tax.threshold.reached': {
    title: 'Ambang pendaftaran tercapai',
    message: 'Omzet telah mencapai ambang pendaftaran {{threshold}} {{currency}}',
  },
  'tax.deadline.vat': {
    title: 'SPT PPN {{period}} segera jatuh tempo',
    message: 'SPT PPN {{period}} ({{range}}) jatuh tempo pada {{dueDate}}.',
  },
  'tax.deadline.vat.overdue': {
    title: 'SPT PPN {{period}} terlambat',
    message: 'Jatuh tempo pada {{dueDate}} dan belum diajukan.',
  },
  'tax.deadline.income': {
    title: 'SPT pajak penghasilan segera jatuh tempo',
    message: '{{returnName}} untuk {{taxYear}} jatuh tempo pada {{dueDate}}',
  },
  'tax.rates.official': {
    title: 'Tarif PPN resmi berbeda dari tarif Anda',
    message: 'Tarif PPN resmi {{country}} berbeda dari tarif Anda. Periksa di pengaturan pajak.',
  },
};

const da: TranslationMap = {
  'rule.matched': {
    title: 'Reglen »{{rule}}« slog til',
    message: '{{payee}}, {{amount}}, konto {{account}}',
  },
  'rule.matched.no_account': {
    title: 'Reglen »{{rule}}« slog til',
    message: '{{payee}}, {{amount}}',
  },
  'rule.matched.more': {
    title: 'Reglen »{{rule}}« slog til',
    message: 'Flere nye rækker: {{count}}',
  },
  'subscription.price_changed': {
    title: 'Abonnementets pris er ændret',
    message:
      '{{vendor}}: {{previous}} → {{current}} {{currency}} ({{delta}} pr. træk, {{yearly}} om året)',
  },
  'review.waiting': {
    title: 'Poster venter på gennemgang',
    message: '{{count}} poster venter i gennemgangsindbakken',
  },
  'note.mentioned': {
    title: 'Du blev nævnt i en note',
    message: '{{actorName}} nævnte dig: {{excerpt}}',
  },
  'statement.uploaded': {
    title: 'Kontoudtog uploadet',
    message: '{{actorName}} uploadede kontoudtoget "{{statementName}}"',
  },
  'import.committed': {
    title: 'Import fuldført',
    message: 'Posteringer importeret af {{actorName}}: {{transactionCount}}',
  },
  'category.created': {
    title: 'Kategori oprettet',
    message: '{{actorName}} oprettede kategorien "{{categoryName}}"',
  },
  'category.updated': {
    title: 'Kategori opdateret',
    message: '{{actorName}} opdaterede kategorien "{{categoryName}}"',
  },
  'category.deleted': {
    title: 'Kategori slettet',
    message: '{{actorName}} slettede kategorien "{{categoryName}}"',
  },
  'member.invited': {
    title: 'Nyt medlem inviteret',
    message: '{{actorName}} inviterede {{invitedEmail}}',
  },
  'member.joined': {
    title: 'Medlem tilsluttet',
    message: '{{memberName}} blev medlem af arbejdsområdet',
  },
  'data.deleted': {
    title: 'Data slettet',
    message: '{{actorName}} slettede {{count}} poster',
  },
  'workspace.updated': {
    title: 'Arbejdsområdets indstillinger opdateret',
    message: '{{actorName}} opdaterede arbejdsområdets indstillinger',
  },
  'parsing.error': {
    title: 'Fejl ved tolkning af kontoudtog',
    message: 'Kontoudtoget kunne ikke behandles',
  },
  'parsing.error.named': {
    title: 'Fejl ved tolkning af kontoudtog',
    message: 'Kontoudtoget "{{statementName}}" kunne ikke behandles',
  },
  'parsing.locked': {
    title: 'Kontoudtog beskyttet med adgangskode',
    message:
      'Filen med kontoudtoget er beskyttet med en adgangskode. Upload en kopi uden adgangskode',
  },
  'parsing.locked.named': {
    title: 'Kontoudtog beskyttet med adgangskode',
    message:
      'Filen "{{statementName}}" er beskyttet med en adgangskode. Upload en kopi uden adgangskode',
  },
  'parsing.damaged': {
    title: 'Kontoudtogets fil er beskadiget',
    message: 'Kontoudtogets fil er beskadiget og kan ikke læses. Download den igen fra din bank',
  },
  'parsing.damaged.named': {
    title: 'Kontoudtogets fil er beskadiget',
    message:
      'Filen "{{statementName}}" er beskadiget og kan ikke læses. Download den igen fra din bank',
  },
  'parsing.unreadable': {
    title: 'Kontoudtogets fil kan ikke læses her',
    message:
      'Kontoudtogets fil kan ikke læses her. Åbn den i en anden PDF-læser, fx Firefox, udskriv den til en ny PDF, og upload den',
  },
  'parsing.unreadable.named': {
    title: 'Kontoudtogets fil kan ikke læses her',
    message:
      'Filen "{{statementName}}" kan ikke læses her. Åbn den i en anden PDF-læser, fx Firefox, udskriv den til en ny PDF, og upload den',
  },
  'import.failed': {
    title: 'Import mislykkedes',
    message: 'Importen mislykkedes med en fejl',
  },
  'backup.failed': {
    title: 'Sikkerhedskopiering mislykkedes',
    message:
      'Den planlagte sikkerhedskopiering af "{{workspace}}" mislykkedes. Åbn indstillingerne for sikkerhedskopiering for at se hvorfor',
  },
  'import.failed.named': {
    title: 'Import mislykkedes',
    message: 'Import af kontoudtoget "{{statementName}}" mislykkedes',
  },
  'transactions.uncategorized': {
    title: 'Ukategoriserede posteringer',
    message: '{{count}} posteringer mangler kategori',
  },
  'receipt.uncategorized': {
    title: 'Ukategoriseret kvittering',
    message: 'Der blev fundet en kvittering uden kategori',
  },
  'receipt.uncategorized.named': {
    title: 'Ukategoriseret kvittering',
    message: 'Kvitteringen "{{receiptName}}" har ingen kategori',
  },
  'payable.marked_paid': {
    title: 'Kreditorpost markeret som betalt',
    message: '{{vendor}} blev markeret som betalt',
  },
  'payable.overdue': {
    title: 'Kreditorpost overskredet',
    message: '{{amount}} til {{vendor}} skulle betales senest {{dueDate}}',
  },
  'payable.due_soon': {
    title: 'Kreditorpost forfalder snart',
    message: '{{amount}} til {{vendor}} skal betales senest {{dueDate}}',
  },
  'budget.exceeded': {
    title: 'Budget overskredet',
    message:
      'Budgettet "{{budgetName}}" har overskredet grænsen for {{period}}: {{spent}} af {{limit}} brugt ({{percentUsed}} %)',
  },
  'budget.exceeded.past': {
    title: 'Budgettet blev overskredet',
    message: 'Budgettet "{{budgetName}}" gik over sin grænse for {{period}}',
  },
  'budget.warning': {
    title: 'Budgetadvarsel',
    message:
      'Budgettet "{{budgetName}}" har nået {{percentUsed}} % af grænsen for {{period}}: {{spent}} af {{limit}} brugt',
  },
  'budget.exceeded.carried_in': {
    title: 'Budget overskredet',
    message:
      'Budgettet "{{budgetName}}" er overskredet for {{period}}: {{spent}} brugt af {{available}} til rådighed, {{percentUsed}} % (grænse {{limit}} + {{carried}} overført fra tidligere perioder)',
  },
  'budget.exceeded.overspent_in': {
    title: 'Budget overskredet',
    message:
      'Budgettet "{{budgetName}}" er overskredet for {{period}}: {{spent}} brugt af {{available}} til rådighed, {{percentUsed}} % (grænse {{limit}} − {{carried}} overforbrug i tidligere perioder)',
  },
  'budget.exceeded.nothing_left': {
    title: 'Budget overskredet',
    message:
      'Budgettet "{{budgetName}}" havde intet tilbage for {{period}}: {{carried}} overforbrug fra tidligere perioder blev overført og brugte hele grænsen på {{limit}}. Brugt: {{spent}}',
  },
  'budget.warning.carried_in': {
    title: 'Budgetadvarsel',
    message:
      'Budgettet "{{budgetName}}" har nået {{percentUsed}} % af det, der er til rådighed for {{period}}: {{spent}} brugt af {{available}} til rådighed (grænse {{limit}} + {{carried}} overført fra tidligere perioder)',
  },
  'budget.warning.overspent_in': {
    title: 'Budgetadvarsel',
    message:
      'Budgettet "{{budgetName}}" har nået {{percentUsed}} % af det, der er til rådighed for {{period}}: {{spent}} brugt af {{available}} til rådighed (grænse {{limit}} − {{carried}} overforbrug i tidligere perioder)',
  },
  'goal.behind': {
    title: '„{{goal}}“ når ikke sin dato i dette tempo',
    message:
      'Lagt til side pr. måned: {{pace}}, nødvendigt: {{required}}. Prognose: {{forecast}}. Måldato: {{dueDate}}.{{note}}',
  },
  'goal.stalled': {
    title: '„{{goal}}“ vokser ikke',
    message:
      'Opsparingen er ikke vokset i de seneste hele måneder ({{months}}). Nødvendigt pr. måned: {{required}}. Måldato: {{dueDate}}.{{note}}',
  },
  'goal.not_feasible': {
    title: '„{{goal}}“: datoen er ikke realistisk',
    message:
      'Nødvendigt pr. måned: {{required}}, frit efter budgetter: {{free}}. Måldato: {{dueDate}}. Du kan flytte datoen eller sænke målbeløbet.{{note}}',
  },
  'goal.overdue': {
    title: '„{{goal}}“: datoen er passeret',
    message: 'Datoen var {{dueDate}}. Mangler at spare op: {{remaining}}.',
  },
  'monthly.recap': {
    title: '{{month}}: din måned i overblik',
    message:
      'Indtægter {{income}}, udgifter {{spent}}, netto {{net}}. Mest ændret: {{changes}}. Rækker der stadig venter i Review: {{waiting}}.',
  },
  'monthly.recap.plain': {
    title: '{{month}}: din måned i overblik',
    message:
      'Indtægter {{income}}, udgifter {{spent}}, netto {{net}}. Rækker der stadig venter i Review: {{waiting}}.',
  },
  'subscription.detected': {
    title: 'Abonnementer fundet',
    message: 'Fundet tilbagevendende betalinger: {{vendors}}',
  },
  'subscription.upcoming': {
    title: 'Kommende abonnementsopkrævninger',
    message: '{{charges}} trækkes snart',
  },
  'subscription.upcoming.one': {
    title: 'Kommende abonnementsopkrævning',
    message: '{{charges}} trækkes snart',
  },
  'tax.threshold.warning': {
    title: 'Grænse for momsregistrering',
    message:
      'Omsætningen har nået {{percentUsed}} % af registreringsgrænsen på {{threshold}} {{currency}}',
  },
  'tax.threshold.reached': {
    title: 'Registreringsgrænsen er nået',
    message: 'Omsætningen har nået registreringsgrænsen på {{threshold}} {{currency}}',
  },
  'tax.deadline.vat': {
    title: 'Momsangivelse for {{period}} forfalder snart',
    message: 'Momsangivelsen for {{period}} ({{range}}) skal indberettes senest {{dueDate}}.',
  },
  'tax.deadline.vat.overdue': {
    title: 'Momsangivelse for {{period}} er overskredet',
    message: 'Skulle indberettes senest {{dueDate}} og er ikke indberettet.',
  },
  'tax.deadline.income': {
    title: 'Selvangivelse forfalder snart',
    message: '{{returnName}} for {{taxYear}} forfalder {{dueDate}}',
  },
  'tax.rates.official': {
    title: 'Officielle momssatser afviger fra dine',
    message:
      'De officielle momssatser for {{country}} afviger fra dine. Gennemgå dem i skatteindstillingerne.',
  },
};

const nb: TranslationMap = {
  'rule.matched': {
    title: 'Regelen «{{rule}}» slo til',
    message: '{{payee}}, {{amount}}, konto {{account}}',
  },
  'rule.matched.no_account': {
    title: 'Regelen «{{rule}}» slo til',
    message: '{{payee}}, {{amount}}',
  },
  'rule.matched.more': {
    title: 'Regelen «{{rule}}» slo til',
    message: 'Flere nye rader: {{count}}',
  },
  'subscription.price_changed': {
    title: 'Abonnementsprisen er endret',
    message:
      '{{vendor}}: {{previous}} → {{current}} {{currency}} ({{delta}} per trekk, {{yearly}} i året)',
  },
  'review.waiting': {
    title: 'Poster venter på gjennomgang',
    message: '{{count}} poster venter i gjennomgangsinnboksen',
  },
  'note.mentioned': {
    title: 'Du ble nevnt i et notat',
    message: '{{actorName}} nevnte deg: {{excerpt}}',
  },
  'statement.uploaded': {
    title: 'Kontoutskrift lastet opp',
    message: '{{actorName}} lastet opp kontoutskriften "{{statementName}}"',
  },
  'import.committed': {
    title: 'Import fullført',
    message: 'Transaksjoner importert av {{actorName}}: {{transactionCount}}',
  },
  'category.created': {
    title: 'Kategori opprettet',
    message: '{{actorName}} opprettet kategorien "{{categoryName}}"',
  },
  'category.updated': {
    title: 'Kategori oppdatert',
    message: '{{actorName}} oppdaterte kategorien "{{categoryName}}"',
  },
  'category.deleted': {
    title: 'Kategori slettet',
    message: '{{actorName}} slettet kategorien "{{categoryName}}"',
  },
  'member.invited': {
    title: 'Nytt medlem invitert',
    message: '{{actorName}} inviterte {{invitedEmail}}',
  },
  'member.joined': {
    title: 'Medlem ble med',
    message: '{{memberName}} ble med i arbeidsområdet',
  },
  'data.deleted': {
    title: 'Data slettet',
    message: '{{actorName}} slettet {{count}} poster',
  },
  'workspace.updated': {
    title: 'Innstillinger for arbeidsområdet oppdatert',
    message: '{{actorName}} oppdaterte innstillingene for arbeidsområdet',
  },
  'parsing.error': {
    title: 'Feil ved tolking av kontoutskrift',
    message: 'Kontoutskriften kunne ikke behandles',
  },
  'parsing.error.named': {
    title: 'Feil ved tolking av kontoutskrift',
    message: 'Kontoutskriften "{{statementName}}" kunne ikke behandles',
  },
  'parsing.locked': {
    title: 'Kontoutskrift beskyttet med passord',
    message: 'Filen med kontoutskriften er beskyttet med passord. Last opp en kopi uten passord',
  },
  'parsing.locked.named': {
    title: 'Kontoutskrift beskyttet med passord',
    message: 'Filen "{{statementName}}" er beskyttet med passord. Last opp en kopi uten passord',
  },
  'parsing.damaged': {
    title: 'Kontoutskriftens fil er skadet',
    message:
      'Kontoutskriftens fil er skadet og kan ikke leses. Last den ned på nytt fra banken din',
  },
  'parsing.damaged.named': {
    title: 'Kontoutskriftens fil er skadet',
    message:
      'Filen "{{statementName}}" er skadet og kan ikke leses. Last den ned på nytt fra banken din',
  },
  'parsing.unreadable': {
    title: 'Kontoutskriftens fil kan ikke leses her',
    message:
      'Kontoutskriftens fil kan ikke leses her. Åpne den i en annen PDF-leser, for eksempel Firefox, skriv den ut til en ny PDF og last opp den',
  },
  'parsing.unreadable.named': {
    title: 'Kontoutskriftens fil kan ikke leses her',
    message:
      'Filen "{{statementName}}" kan ikke leses her. Åpne den i en annen PDF-leser, for eksempel Firefox, skriv den ut til en ny PDF og last opp den',
  },
  'import.failed': {
    title: 'Import mislyktes',
    message: 'Importen mislyktes med en feil',
  },
  'backup.failed': {
    title: 'Sikkerhetskopiering mislyktes',
    message:
      'Den planlagte sikkerhetskopieringen av «{{workspace}}» mislyktes. Åpne innstillingene for sikkerhetskopiering for å se hvorfor',
  },
  'import.failed.named': {
    title: 'Import mislyktes',
    message: 'Import av kontoutskriften "{{statementName}}" mislyktes',
  },
  'transactions.uncategorized': {
    title: 'Ukategoriserte transaksjoner',
    message: '{{count}} transaksjoner mangler kategori',
  },
  'receipt.uncategorized': {
    title: 'Ukategorisert kvittering',
    message: 'Det ble funnet en kvittering uten kategori',
  },
  'receipt.uncategorized.named': {
    title: 'Ukategorisert kvittering',
    message: 'Kvitteringen "{{receiptName}}" har ingen kategori',
  },
  'payable.marked_paid': {
    title: 'Leverandørgjeld merket som betalt',
    message: '{{vendor}} ble merket som betalt',
  },
  'payable.overdue': {
    title: 'Leverandørgjeld forfalt',
    message: '{{amount}} til {{vendor}} skulle vært betalt innen {{dueDate}}',
  },
  'payable.due_soon': {
    title: 'Leverandørgjeld forfaller snart',
    message: '{{amount}} til {{vendor}} skal betales innen {{dueDate}}',
  },
  'budget.exceeded': {
    title: 'Budsjett overskredet',
    message:
      'Budsjettet "{{budgetName}}" har overskredet grensen for {{period}}: {{spent}} av {{limit}} brukt ({{percentUsed}} %)',
  },
  'budget.exceeded.past': {
    title: 'Budsjettet ble overskredet',
    message: 'Budsjettet "{{budgetName}}" gikk over grensen for {{period}}',
  },
  'budget.warning': {
    title: 'Budsjettvarsel',
    message:
      'Budsjettet "{{budgetName}}" har nådd {{percentUsed}} % av grensen for {{period}}: {{spent}} av {{limit}} brukt',
  },
  'budget.exceeded.carried_in': {
    title: 'Budsjett overskredet',
    message:
      'Budsjettet "{{budgetName}}" er overskredet for {{period}}: {{spent}} brukt av {{available}} tilgjengelig, {{percentUsed}} % (grense {{limit}} + {{carried}} overført fra tidligere perioder)',
  },
  'budget.exceeded.overspent_in': {
    title: 'Budsjett overskredet',
    message:
      'Budsjettet "{{budgetName}}" er overskredet for {{period}}: {{spent}} brukt av {{available}} tilgjengelig, {{percentUsed}} % (grense {{limit}} − {{carried}} overforbruk i tidligere perioder)',
  },
  'budget.exceeded.nothing_left': {
    title: 'Budsjett overskredet',
    message:
      'Budsjettet "{{budgetName}}" hadde ingenting igjen for {{period}}: {{carried}} overforbruk fra tidligere perioder ble overført og brukte opp grensen på {{limit}}. Brukt: {{spent}}',
  },
  'budget.warning.carried_in': {
    title: 'Budsjettvarsel',
    message:
      'Budsjettet "{{budgetName}}" har nådd {{percentUsed}} % av det som er tilgjengelig for {{period}}: {{spent}} brukt av {{available}} tilgjengelig (grense {{limit}} + {{carried}} overført fra tidligere perioder)',
  },
  'budget.warning.overspent_in': {
    title: 'Budsjettvarsel',
    message:
      'Budsjettet "{{budgetName}}" har nådd {{percentUsed}} % av det som er tilgjengelig for {{period}}: {{spent}} brukt av {{available}} tilgjengelig (grense {{limit}} − {{carried}} overforbruk i tidligere perioder)',
  },
  'goal.behind': {
    title: '«{{goal}}» rekker ikke datoen i dette tempoet',
    message:
      'Lagt til side per måned: {{pace}}, nødvendig: {{required}}. Prognose: {{forecast}}. Måldato: {{dueDate}}.{{note}}',
  },
  'goal.stalled': {
    title: '«{{goal}}» vokser ikke',
    message:
      'Sparingen har ikke vokst de siste hele månedene ({{months}}). Nødvendig per måned: {{required}}. Måldato: {{dueDate}}.{{note}}',
  },
  'goal.not_feasible': {
    title: '«{{goal}}»: datoen er ikke realistisk',
    message:
      'Nødvendig per måned: {{required}}, ledig etter budsjetter: {{free}}. Måldato: {{dueDate}}. Du kan flytte datoen eller senke målbeløpet.{{note}}',
  },
  'goal.overdue': {
    title: '«{{goal}}»: datoen er passert',
    message: 'Datoen var {{dueDate}}. Gjenstår å spare: {{remaining}}.',
  },
  'monthly.recap': {
    title: '{{month}}: måneden din i korte trekk',
    message:
      'Inntekter {{income}}, utgifter {{spent}}, netto {{net}}. Mest endret: {{changes}}. Rader som fortsatt venter i Review: {{waiting}}.',
  },
  'monthly.recap.plain': {
    title: '{{month}}: måneden din i korte trekk',
    message:
      'Inntekter {{income}}, utgifter {{spent}}, netto {{net}}. Rader som fortsatt venter i Review: {{waiting}}.',
  },
  'subscription.detected': {
    title: 'Abonnementer oppdaget',
    message: 'Fant gjentakende betalinger: {{vendors}}',
  },
  'subscription.upcoming': {
    title: 'Kommende abonnementsbelastninger',
    message: '{{charges}} trekkes snart',
  },
  'subscription.upcoming.one': {
    title: 'Kommende abonnementsbelastning',
    message: '{{charges}} trekkes snart',
  },
  'tax.threshold.warning': {
    title: 'Grense for mva-registrering',
    message:
      'Omsetningen har nådd {{percentUsed}} % av registreringsgrensen på {{threshold}} {{currency}}',
  },
  'tax.threshold.reached': {
    title: 'Registreringsgrensen er nådd',
    message: 'Omsetningen har nådd registreringsgrensen på {{threshold}} {{currency}}',
  },
  'tax.deadline.vat': {
    title: 'Mva-melding for {{period}} forfaller snart',
    message: 'Mva-meldingen for {{period}} ({{range}}) skal leveres innen {{dueDate}}.',
  },
  'tax.deadline.vat.overdue': {
    title: 'Mva-melding for {{period}} er forfalt',
    message: 'Skulle vært levert innen {{dueDate}} og er ikke levert.',
  },
  'tax.deadline.income': {
    title: 'Skattemelding forfaller snart',
    message: '{{returnName}} for {{taxYear}} forfaller {{dueDate}}',
  },
  'tax.rates.official': {
    title: 'Offisielle mva-satser avviker fra dine',
    message:
      'De offisielle mva-satsene for {{country}} avviker fra dine. Gå gjennom dem i skatteinnstillingene.',
  },
};

const nn: TranslationMap = {
  'rule.matched': {
    title: 'Regelen «{{rule}}» slo til',
    message: '{{payee}}, {{amount}}, konto {{account}}',
  },
  'rule.matched.no_account': {
    title: 'Regelen «{{rule}}» slo til',
    message: '{{payee}}, {{amount}}',
  },
  'rule.matched.more': {
    title: 'Regelen «{{rule}}» slo til',
    message: 'Fleire nye rader: {{count}}',
  },
  'subscription.price_changed': {
    title: 'Abonnementsprisen er endra',
    message:
      '{{vendor}}: {{previous}} → {{current}} {{currency}} ({{delta}} per trekk, {{yearly}} i året)',
  },
  'review.waiting': {
    title: 'Postar ventar på gjennomgang',
    message: '{{count}} postar ventar i gjennomgangsinnboksen',
  },
  'note.mentioned': {
    title: 'Du vart nemnd i eit notat',
    message: '{{actorName}} nemnde deg: {{excerpt}}',
  },
  'statement.uploaded': {
    title: 'Kontoutskrift lasta opp',
    message: '{{actorName}} lasta opp kontoutskrifta "{{statementName}}"',
  },
  'import.committed': {
    title: 'Import fullført',
    message: 'Transaksjonar importerte av {{actorName}}: {{transactionCount}}',
  },
  'category.created': {
    title: 'Kategori oppretta',
    message: '{{actorName}} oppretta kategorien "{{categoryName}}"',
  },
  'category.updated': {
    title: 'Kategori oppdatert',
    message: '{{actorName}} oppdaterte kategorien "{{categoryName}}"',
  },
  'category.deleted': {
    title: 'Kategori sletta',
    message: '{{actorName}} sletta kategorien "{{categoryName}}"',
  },
  'member.invited': {
    title: 'Nytt medlem invitert',
    message: '{{actorName}} inviterte {{invitedEmail}}',
  },
  'member.joined': {
    title: 'Medlem vart med',
    message: '{{memberName}} vart med i arbeidsområdet',
  },
  'data.deleted': {
    title: 'Data sletta',
    message: '{{actorName}} sletta {{count}} postar',
  },
  'workspace.updated': {
    title: 'Innstillingar for arbeidsområdet oppdaterte',
    message: '{{actorName}} oppdaterte innstillingane for arbeidsområdet',
  },
  'parsing.error': {
    title: 'Feil ved tolking av kontoutskrift',
    message: 'Kontoutskrifta kunne ikkje handsamast',
  },
  'parsing.error.named': {
    title: 'Feil ved tolking av kontoutskrift',
    message: 'Kontoutskrifta "{{statementName}}" kunne ikkje handsamast',
  },
  'parsing.locked': {
    title: 'Kontoutskrift verna med passord',
    message: 'Fila med kontoutskrifta er verna med passord. Last opp ein kopi utan passord',
  },
  'parsing.locked.named': {
    title: 'Kontoutskrift verna med passord',
    message: 'Fila "{{statementName}}" er verna med passord. Last opp ein kopi utan passord',
  },
  'parsing.damaged': {
    title: 'Fila til kontoutskrifta er skadd',
    message:
      'Fila til kontoutskrifta er skadd og kan ikkje lesast. Last ho ned på nytt frå banken din',
  },
  'parsing.damaged.named': {
    title: 'Fila til kontoutskrifta er skadd',
    message:
      'Fila "{{statementName}}" er skadd og kan ikkje lesast. Last ho ned på nytt frå banken din',
  },
  'parsing.unreadable': {
    title: 'Fila til kontoutskrifta kan ikkje lesast her',
    message:
      'Fila til kontoutskrifta kan ikkje lesast her. Opne ho i ein annan PDF-lesar, til dømes Firefox, skriv ho ut til ein ny PDF og last opp den',
  },
  'parsing.unreadable.named': {
    title: 'Fila til kontoutskrifta kan ikkje lesast her',
    message:
      'Fila "{{statementName}}" kan ikkje lesast her. Opne ho i ein annan PDF-lesar, til dømes Firefox, skriv ho ut til ein ny PDF og last opp den',
  },
  'import.failed': {
    title: 'Import mislukkast',
    message: 'Importen mislukkast med ein feil',
  },
  'backup.failed': {
    title: 'Tryggingskopiering mislukkast',
    message:
      'Den planlagde tryggingskopieringa av «{{workspace}}» mislukkast. Opne innstillingane for tryggingskopiering for å sjå kvifor',
  },
  'import.failed.named': {
    title: 'Import mislukkast',
    message: 'Import av kontoutskrifta "{{statementName}}" mislukkast',
  },
  'transactions.uncategorized': {
    title: 'Ukategoriserte transaksjonar',
    message: '{{count}} transaksjonar manglar kategori',
  },
  'receipt.uncategorized': {
    title: 'Ukategorisert kvittering',
    message: 'Det vart funnen ei kvittering utan kategori',
  },
  'receipt.uncategorized.named': {
    title: 'Ukategorisert kvittering',
    message: 'Kvitteringa "{{receiptName}}" har ingen kategori',
  },
  'payable.marked_paid': {
    title: 'Leverandørgjeld merkt som betalt',
    message: '{{vendor}} vart merkt som betalt',
  },
  'payable.overdue': {
    title: 'Leverandørgjeld forfallen',
    message: '{{amount}} til {{vendor}} skulle vore betalt innan {{dueDate}}',
  },
  'payable.due_soon': {
    title: 'Leverandørgjeld forfell snart',
    message: '{{amount}} til {{vendor}} skal betalast innan {{dueDate}}',
  },
  'budget.exceeded': {
    title: 'Budsjett overskride',
    message:
      'Budsjettet "{{budgetName}}" har overskride grensa for {{period}}: {{spent}} av {{limit}} brukt ({{percentUsed}} %)',
  },
  'budget.exceeded.past': {
    title: 'Budsjettet vart overskride',
    message: 'Budsjettet "{{budgetName}}" gjekk over grensa for {{period}}',
  },
  'budget.warning': {
    title: 'Budsjettåtvaring',
    message:
      'Budsjettet "{{budgetName}}" har nådd {{percentUsed}} % av grensa for {{period}}: {{spent}} av {{limit}} brukt',
  },
  'budget.exceeded.carried_in': {
    title: 'Budsjett overskride',
    message:
      'Budsjettet "{{budgetName}}" er overskride for {{period}}: {{spent}} brukt av {{available}} tilgjengeleg, {{percentUsed}} % (grense {{limit}} + {{carried}} overført frå tidlegare periodar)',
  },
  'budget.exceeded.overspent_in': {
    title: 'Budsjett overskride',
    message:
      'Budsjettet "{{budgetName}}" er overskride for {{period}}: {{spent}} brukt av {{available}} tilgjengeleg, {{percentUsed}} % (grense {{limit}} − {{carried}} overforbruk i tidlegare periodar)',
  },
  'budget.exceeded.nothing_left': {
    title: 'Budsjett overskride',
    message:
      'Budsjettet "{{budgetName}}" hadde ingenting att for {{period}}: {{carried}} overforbruk frå tidlegare periodar vart overført og brukte opp grensa på {{limit}}. Brukt: {{spent}}',
  },
  'budget.warning.carried_in': {
    title: 'Budsjettåtvaring',
    message:
      'Budsjettet "{{budgetName}}" har nådd {{percentUsed}} % av det som er tilgjengeleg for {{period}}: {{spent}} brukt av {{available}} tilgjengeleg (grense {{limit}} + {{carried}} overført frå tidlegare periodar)',
  },
  'budget.warning.overspent_in': {
    title: 'Budsjettåtvaring',
    message:
      'Budsjettet "{{budgetName}}" har nådd {{percentUsed}} % av det som er tilgjengeleg for {{period}}: {{spent}} brukt av {{available}} tilgjengeleg (grense {{limit}} − {{carried}} overforbruk i tidlegare periodar)',
  },
  'goal.behind': {
    title: '«{{goal}}» rekk ikkje datoen i dette tempoet',
    message:
      'Lagt til side per månad: {{pace}}, nødvendig: {{required}}. Prognose: {{forecast}}. Måldato: {{dueDate}}.{{note}}',
  },
  'goal.stalled': {
    title: '«{{goal}}» veks ikkje',
    message:
      'Sparinga har ikkje vakse dei siste heile månadene ({{months}}). Nødvendig per månad: {{required}}. Måldato: {{dueDate}}.{{note}}',
  },
  'goal.not_feasible': {
    title: '«{{goal}}»: datoen er ikkje realistisk',
    message:
      'Nødvendig per månad: {{required}}, ledig etter budsjett: {{free}}. Måldato: {{dueDate}}. Du kan flytte datoen eller senke målbeløpet.{{note}}',
  },
  'goal.overdue': {
    title: '«{{goal}}»: datoen er passert',
    message: 'Datoen var {{dueDate}}. Står att å spare: {{remaining}}.',
  },
  'monthly.recap': {
    title: '{{month}}: månaden din i korte drag',
    message:
      'Inntekter {{income}}, utgifter {{spent}}, netto {{net}}. Mest endra: {{changes}}. Rader som framleis ventar i Review: {{waiting}}.',
  },
  'monthly.recap.plain': {
    title: '{{month}}: månaden din i korte drag',
    message:
      'Inntekter {{income}}, utgifter {{spent}}, netto {{net}}. Rader som framleis ventar i Review: {{waiting}}.',
  },
  'subscription.detected': {
    title: 'Abonnement oppdaga',
    message: 'Fann gjentakande betalingar: {{vendors}}',
  },
  'subscription.upcoming': {
    title: 'Komande abonnementsbelastingar',
    message: '{{charges}} vert trekt snart',
  },
  'subscription.upcoming.one': {
    title: 'Komande abonnementsbelasting',
    message: '{{charges}} vert trekt snart',
  },
  'tax.threshold.warning': {
    title: 'Grense for mva-registrering',
    message:
      'Omsetninga har nådd {{percentUsed}} % av registreringsgrensa på {{threshold}} {{currency}}',
  },
  'tax.threshold.reached': {
    title: 'Registreringsgrensa er nådd',
    message: 'Omsetninga har nådd registreringsgrensa på {{threshold}} {{currency}}',
  },
  'tax.deadline.vat': {
    title: 'Mva-melding for {{period}} forfell snart',
    message: 'Mva-meldinga for {{period}} ({{range}}) skal leverast innan {{dueDate}}.',
  },
  'tax.deadline.vat.overdue': {
    title: 'Mva-melding for {{period}} er forfallen',
    message: 'Skulle vore levert innan {{dueDate}} og er ikkje levert.',
  },
  'tax.deadline.income': {
    title: 'Skattemelding forfell snart',
    message: '{{returnName}} for {{taxYear}} forfell {{dueDate}}',
  },
  'tax.rates.official': {
    title: 'Offisielle mva-satsar avvik frå dine',
    message:
      'Dei offisielle mva-satsane for {{country}} avvik frå dine. Gå gjennom dei i skatteinnstillingane.',
  },
};

const fi: TranslationMap = {
  'rule.matched': {
    title: 'Sääntö ”{{rule}}” osui',
    message: '{{payee}}, {{amount}}, tili {{account}}',
  },
  'rule.matched.no_account': {
    title: 'Sääntö ”{{rule}}” osui',
    message: '{{payee}}, {{amount}}',
  },
  'rule.matched.more': {
    title: 'Sääntö ”{{rule}}” osui',
    message: 'Muita uusia rivejä: {{count}}',
  },
  'subscription.price_changed': {
    title: 'Tilauksen hinta muuttui',
    message:
      '{{vendor}}: {{previous}} → {{current}} {{currency}} ({{delta}} per veloitus, {{yearly}} vuodessa)',
  },
  'review.waiting': {
    title: 'Kohteita odottaa tarkistusta',
    message: '{{count}} kohdetta odottaa tarkistuslaatikossa',
  },
  'note.mentioned': {
    title: 'Sinut mainittiin muistiinpanossa',
    message: '{{actorName}} mainitsi sinut: {{excerpt}}',
  },
  'statement.uploaded': {
    title: 'Tiliote ladattu',
    message: '{{actorName}} latasi tiliotteen "{{statementName}}"',
  },
  'import.committed': {
    title: 'Tuonti valmis',
    message: '{{actorName}} toi tapahtumia: {{transactionCount}}',
  },
  'category.created': {
    title: 'Kategoria luotu',
    message: '{{actorName}} loi kategorian "{{categoryName}}"',
  },
  'category.updated': {
    title: 'Kategoria päivitetty',
    message: '{{actorName}} päivitti kategorian "{{categoryName}}"',
  },
  'category.deleted': {
    title: 'Kategoria poistettu',
    message: '{{actorName}} poisti kategorian "{{categoryName}}"',
  },
  'member.invited': {
    title: 'Uusi jäsen kutsuttu',
    message: '{{actorName}} kutsui {{invitedEmail}}',
  },
  'member.joined': {
    title: 'Jäsen liittyi',
    message: '{{memberName}} liittyi työtilaan',
  },
  'data.deleted': {
    title: 'Tietoja poistettu',
    message: '{{actorName}} poisti {{count}} tietuetta',
  },
  'workspace.updated': {
    title: 'Työtilan asetukset päivitetty',
    message: '{{actorName}} päivitti työtilan asetuksia',
  },
  'parsing.error': {
    title: 'Virhe tiliotteen jäsennyksessä',
    message: 'Tiliotteen käsittely ei onnistunut',
  },
  'parsing.error.named': {
    title: 'Virhe tiliotteen jäsennyksessä',
    message: 'Tiliotteen "{{statementName}}" käsittely ei onnistunut',
  },
  'parsing.locked': {
    title: 'Tiliote on suojattu salasanalla',
    message: 'Tiliotetiedosto on suojattu salasanalla. Lataa kopio ilman salasanaa',
  },
  'parsing.locked.named': {
    title: 'Tiliote on suojattu salasanalla',
    message: 'Tiedosto "{{statementName}}" on suojattu salasanalla. Lataa kopio ilman salasanaa',
  },
  'parsing.damaged': {
    title: 'Tiliotteen tiedosto on vioittunut',
    message: 'Tiliotteen tiedosto on vioittunut eikä sitä voi lukea. Lataa se uudelleen pankistasi',
  },
  'parsing.damaged.named': {
    title: 'Tiliotteen tiedosto on vioittunut',
    message:
      'Tiedosto "{{statementName}}" on vioittunut eikä sitä voi lukea. Lataa se uudelleen pankistasi',
  },
  'parsing.unreadable': {
    title: 'Tiliotteen tiedostoa ei voi lukea täällä',
    message:
      'Tiliotteen tiedostoa ei voi lukea täällä. Avaa se toisessa PDF-lukijassa, kuten Firefoxissa, tulosta se uudeksi PDF:ksi ja lataa se',
  },
  'parsing.unreadable.named': {
    title: 'Tiliotteen tiedostoa ei voi lukea täällä',
    message:
      'Tiedostoa "{{statementName}}" ei voi lukea täällä. Avaa se toisessa PDF-lukijassa, kuten Firefoxissa, tulosta se uudeksi PDF:ksi ja lataa se',
  },
  'import.failed': {
    title: 'Tuonti epäonnistui',
    message: 'Tuonti päättyi virheeseen',
  },
  'backup.failed': {
    title: 'Varmuuskopiointi epäonnistui',
    message:
      'Työtilan ”{{workspace}}” ajastettu varmuuskopiointi epäonnistui. Avaa varmuuskopioinnin asetukset nähdäksesi syyn',
  },
  'import.failed.named': {
    title: 'Tuonti epäonnistui',
    message: 'Tiliotteen "{{statementName}}" tuonti epäonnistui',
  },
  'transactions.uncategorized': {
    title: 'Luokittelemattomat tapahtumat',
    message: '{{count}} tapahtumaa tarvitsee kategorian',
  },
  'receipt.uncategorized': {
    title: 'Luokittelematon kuitti',
    message: 'Löytyi kuitti ilman kategoriaa',
  },
  'receipt.uncategorized.named': {
    title: 'Luokittelematon kuitti',
    message: 'Kuitilla "{{receiptName}}" ei ole kategoriaa',
  },
  'payable.marked_paid': {
    title: 'Ostovelka merkitty maksetuksi',
    message: '{{vendor}} merkittiin maksetuksi',
  },
  'payable.overdue': {
    title: 'Ostovelka myöhässä',
    message: '{{vendor}}: {{amount}}, erääntyi {{dueDate}}',
  },
  'payable.due_soon': {
    title: 'Ostovelka erääntyy pian',
    message: '{{vendor}}: {{amount}}, erääntyy {{dueDate}}',
  },
  'budget.exceeded': {
    title: 'Budjetti ylitetty',
    message:
      'Budjetti "{{budgetName}}" on ylittänyt rajansa ajalta {{period}}: käytetty {{spent}} / {{limit}} ({{percentUsed}} %)',
  },
  'budget.exceeded.past': {
    title: 'Budjetti ylittyi',
    message: 'Budjetti "{{budgetName}}" ylitti rajansa jaksolla {{period}}',
  },
  'budget.warning': {
    title: 'Budjettivaroitus',
    message:
      'Budjetti "{{budgetName}}" on saavuttanut {{percentUsed}} % rajastaan ajalta {{period}}: käytetty {{spent}} / {{limit}}',
  },
  'budget.exceeded.carried_in': {
    title: 'Budjetti ylitetty',
    message:
      'Budjetti "{{budgetName}}" on ylitetty ajalta {{period}}: käytetty {{spent}} / {{available}} käytettävissä, {{percentUsed}} % (raja {{limit}} + {{carried}} siirretty aiemmilta jaksoilta)',
  },
  'budget.exceeded.overspent_in': {
    title: 'Budjetti ylitetty',
    message:
      'Budjetti "{{budgetName}}" on ylitetty ajalta {{period}}: käytetty {{spent}} / {{available}} käytettävissä, {{percentUsed}} % (raja {{limit}} − {{carried}} ylitystä aiemmilta jaksoilta)',
  },
  'budget.exceeded.nothing_left': {
    title: 'Budjetti ylitetty',
    message:
      'Budjetissa "{{budgetName}}" ei ollut mitään jäljellä ajalle {{period}}: aiempien jaksojen {{carried}} ylitys siirtyi ja käytti koko {{limit}} rajan. Käytetty: {{spent}}',
  },
  'budget.warning.carried_in': {
    title: 'Budjettivaroitus',
    message:
      'Budjetti "{{budgetName}}" on saavuttanut {{percentUsed}} % käytettävissä olevasta ajalta {{period}}: käytetty {{spent}} / {{available}} käytettävissä (raja {{limit}} + {{carried}} siirretty aiemmilta jaksoilta)',
  },
  'budget.warning.overspent_in': {
    title: 'Budjettivaroitus',
    message:
      'Budjetti "{{budgetName}}" on saavuttanut {{percentUsed}} % käytettävissä olevasta ajalta {{period}}: käytetty {{spent}} / {{available}} käytettävissä (raja {{limit}} − {{carried}} ylitystä aiemmilta jaksoilta)',
  },
  'goal.behind': {
    title: '”{{goal}}” ei ehdi määräpäiväänsä tällä tahdilla',
    message:
      'Säästetty kuukaudessa: {{pace}}, tarvitaan: {{required}}. Ennuste: {{forecast}}. Tavoitepäivä: {{dueDate}}.{{note}}',
  },
  'goal.stalled': {
    title: '”{{goal}}” ei kasva',
    message:
      'Säästöt eivät ole kasvaneet viimeisten kokonaisten kuukausien aikana ({{months}}). Tarvitaan kuukaudessa: {{required}}. Tavoitepäivä: {{dueDate}}.{{note}}',
  },
  'goal.not_feasible': {
    title: '”{{goal}}”: määräpäivä ei ole realistinen',
    message:
      'Tarvitaan kuukaudessa: {{required}}, vapaana budjettien jälkeen: {{free}}. Tavoitepäivä: {{dueDate}}. Voit siirtää päivää tai pienentää tavoitesummaa.{{note}}',
  },
  'goal.overdue': {
    title: '”{{goal}}”: määräpäivä on mennyt',
    message: 'Tavoitepäivä oli {{dueDate}}. Säästettävää jäljellä: {{remaining}}.',
  },
  'monthly.recap': {
    title: '{{month}}: kuukautesi yhteenveto',
    message:
      "Tulot {{income}}, menot {{spent}}, netto {{net}}. Eniten muuttuneet: {{changes}}. Review'ssa vielä odottavat rivit: {{waiting}}.",
  },
  'monthly.recap.plain': {
    title: '{{month}}: kuukautesi yhteenveto',
    message:
      "Tulot {{income}}, menot {{spent}}, netto {{net}}. Review'ssa vielä odottavat rivit: {{waiting}}.",
  },
  'subscription.detected': {
    title: 'Tilauksia havaittu',
    message: 'Löytyi toistuvia maksuja: {{vendors}}',
  },
  'subscription.upcoming': {
    title: 'Tulevat tilausveloitukset',
    message: 'Veloitetaan pian: {{charges}}',
  },
  'subscription.upcoming.one': {
    title: 'Tuleva tilausveloitus',
    message: 'Veloitetaan pian: {{charges}}',
  },
  'tax.threshold.warning': {
    title: 'ALV-rekisteröinnin raja',
    message:
      'Liikevaihto on saavuttanut {{percentUsed}} % rekisteröintirajasta {{threshold}} {{currency}}',
  },
  'tax.threshold.reached': {
    title: 'Rekisteröintiraja saavutettu',
    message: 'Liikevaihto on saavuttanut rekisteröintirajan {{threshold}} {{currency}}',
  },
  'tax.deadline.vat': {
    title: 'ALV-ilmoitus erääntyy pian ({{period}})',
    message: 'ALV-ilmoitus ({{period}}, {{range}}) erääntyy {{dueDate}}.',
  },
  'tax.deadline.vat.overdue': {
    title: 'ALV-ilmoitus myöhässä ({{period}})',
    message: 'Erääntyi {{dueDate}}, eikä sitä ole jätetty.',
  },
  'tax.deadline.income': {
    title: 'Veroilmoitus erääntyy pian',
    message: '{{returnName}} vuodelle {{taxYear}} erääntyy {{dueDate}}',
  },
  'tax.rates.official': {
    title: 'Viralliset ALV-kannat poikkeavat omistasi',
    message:
      'Viralliset ALV-kannat ({{country}}) poikkeavat omistasi. Tarkista ne veroasetuksista.',
  },
};

const is: TranslationMap = {
  'rule.matched': {
    title: 'Reglan „{{rule}}“ átti við',
    message: '{{payee}}, {{amount}}, reikningur {{account}}',
  },
  'rule.matched.no_account': {
    title: 'Reglan „{{rule}}“ átti við',
    message: '{{payee}}, {{amount}}',
  },
  'rule.matched.more': {
    title: 'Reglan „{{rule}}“ átti við',
    message: 'Fleiri nýjar línur: {{count}}',
  },
  'subscription.price_changed': {
    title: 'Verð áskriftar breyttist',
    message:
      '{{vendor}}: {{previous}} → {{current}} {{currency}} ({{delta}} á hverja færslu, {{yearly}} á ári)',
  },
  'review.waiting': {
    title: 'Færslur bíða yfirferðar',
    message: '{{count}} færslur bíða í yfirferðarhólfinu',
  },
  'note.mentioned': {
    title: 'Þú varst nefnd í athugasemd',
    message: '{{actorName}} nefndi þig: {{excerpt}}',
  },
  'statement.uploaded': {
    title: 'Yfirliti hlaðið upp',
    message: '{{actorName}} hlóð upp yfirlitinu "{{statementName}}"',
  },
  'import.committed': {
    title: 'Innflutningi lokið',
    message: 'Færslur sem {{actorName}} flutti inn: {{transactionCount}}',
  },
  'category.created': {
    title: 'Kategoría búin til',
    message: '{{actorName}} bjó til kategoríuna "{{categoryName}}"',
  },
  'category.updated': {
    title: 'Kategoría uppfærð',
    message: '{{actorName}} uppfærði kategoríuna "{{categoryName}}"',
  },
  'category.deleted': {
    title: 'Kategoríu eytt',
    message: '{{actorName}} eyddi kategoríunni "{{categoryName}}"',
  },
  'member.invited': {
    title: 'Nýjum meðlim boðið',
    message: '{{actorName}} bauð {{invitedEmail}}',
  },
  'member.joined': {
    title: 'Meðlimur gekk til liðs',
    message: '{{memberName}} gekk til liðs við vinnusvæðið',
  },
  'data.deleted': {
    title: 'Gögnum eytt',
    message: '{{actorName}} eyddi {{count}} skrám',
  },
  'workspace.updated': {
    title: 'Stillingar vinnusvæðis uppfærðar',
    message: '{{actorName}} uppfærði stillingar vinnusvæðisins',
  },
  'parsing.error': {
    title: 'Villa við þáttun yfirlits',
    message: 'Ekki var unnt að vinna úr yfirlitinu',
  },
  'parsing.error.named': {
    title: 'Villa við þáttun yfirlits',
    message: 'Ekki var unnt að vinna úr yfirlitinu "{{statementName}}"',
  },
  'parsing.locked': {
    title: 'Yfirlit varið með lykilorði',
    message: 'Skráin með yfirlitinu er varin með lykilorði. Hladdu upp afriti án lykilorðs',
  },
  'parsing.locked.named': {
    title: 'Yfirlit varið með lykilorði',
    message: 'Skráin "{{statementName}}" er varin með lykilorði. Hladdu upp afriti án lykilorðs',
  },
  'parsing.damaged': {
    title: 'Skrá yfirlitsins er skemmd',
    message:
      'Skrá yfirlitsins er skemmd og ekki hægt að lesa hana. Sæktu hana aftur frá bankanum þínum',
  },
  'parsing.damaged.named': {
    title: 'Skrá yfirlitsins er skemmd',
    message:
      'Skráin "{{statementName}}" er skemmd og ekki hægt að lesa hana. Sæktu hana aftur frá bankanum þínum',
  },
  'parsing.unreadable': {
    title: 'Ekki er hægt að lesa skrá yfirlitsins hér',
    message:
      'Ekki er hægt að lesa skrá yfirlitsins hér. Opnaðu hana í öðrum PDF-lesara, til dæmis Firefox, prentaðu hana í nýja PDF-skrá og hladdu henni upp',
  },
  'parsing.unreadable.named': {
    title: 'Ekki er hægt að lesa skrá yfirlitsins hér',
    message:
      'Ekki er hægt að lesa skrána "{{statementName}}" hér. Opnaðu hana í öðrum PDF-lesara, til dæmis Firefox, prentaðu hana í nýja PDF-skrá og hladdu henni upp',
  },
  'import.failed': {
    title: 'Innflutningur mistókst',
    message: 'Innflutningur endaði með villu',
  },
  'backup.failed': {
    title: 'Öryggisafritun mistókst',
    message:
      'Áætluð öryggisafritun „{{workspace}}“ mistókst. Opnaðu stillingar öryggisafritunar til að sjá hvers vegna',
  },
  'import.failed.named': {
    title: 'Innflutningur mistókst',
    message: 'Innflutningur yfirlitsins "{{statementName}}" mistókst',
  },
  'transactions.uncategorized': {
    title: 'Óflokkaðar færslur',
    message: '{{count}} færslur þurfa kategoríu',
  },
  'receipt.uncategorized': {
    title: 'Óflokkuð kvittun',
    message: 'Kvittun án kategoríu fannst',
  },
  'receipt.uncategorized.named': {
    title: 'Óflokkuð kvittun',
    message: 'Kvittunin "{{receiptName}}" hefur enga kategoríu',
  },
  'payable.marked_paid': {
    title: 'Skuld merkt sem greidd',
    message: '{{vendor}} var merkt sem greidd',
  },
  'payable.overdue': {
    title: 'Skuld í vanskilum',
    message: '{{vendor}}: {{amount}}, gjalddagi var {{dueDate}}',
  },
  'payable.due_soon': {
    title: 'Skuld á gjalddaga á næstunni',
    message: '{{vendor}}: {{amount}}, gjalddagi {{dueDate}}',
  },
  'budget.exceeded': {
    title: 'Fjárhagsáætlun yfirfarin',
    message:
      'Fjárhagsáætlunin "{{budgetName}}" hefur farið yfir markið fyrir {{period}}: {{spent}} af {{limit}} eytt ({{percentUsed}} %)',
  },
  'budget.exceeded.past': {
    title: 'Farið var yfir fjárhagsáætlun',
    message: 'Fjárhagsáætlunin "{{budgetName}}" fór yfir markið fyrir {{period}}',
  },
  'budget.warning': {
    title: 'Viðvörun fjárhagsáætlunar',
    message:
      'Fjárhagsáætlunin "{{budgetName}}" hefur náð {{percentUsed}} % af markinu fyrir {{period}}: {{spent}} af {{limit}} eytt',
  },
  'budget.exceeded.carried_in': {
    title: 'Fjárhagsáætlun yfirfarin',
    message:
      'Fjárhagsáætlunin "{{budgetName}}" er komin yfir fyrir {{period}}: {{spent}} eytt af {{available}} tiltækum, {{percentUsed}} % (mark {{limit}} + {{carried}} flutt frá fyrri tímabilum)',
  },
  'budget.exceeded.overspent_in': {
    title: 'Fjárhagsáætlun yfirfarin',
    message:
      'Fjárhagsáætlunin "{{budgetName}}" er komin yfir fyrir {{period}}: {{spent}} eytt af {{available}} tiltækum, {{percentUsed}} % (mark {{limit}} − {{carried}} umframeyðsla fyrri tímabila)',
  },
  'budget.exceeded.nothing_left': {
    title: 'Fjárhagsáætlun yfirfarin',
    message:
      'Fjárhagsáætlunin "{{budgetName}}" átti ekkert eftir fyrir {{period}}: {{carried}} umframeyðsla fyrri tímabila var flutt yfir og kláraði markið {{limit}}. Eytt: {{spent}}',
  },
  'budget.warning.carried_in': {
    title: 'Viðvörun fjárhagsáætlunar',
    message:
      'Fjárhagsáætlunin "{{budgetName}}" hefur náð {{percentUsed}} % af því sem er tiltækt fyrir {{period}}: {{spent}} eytt af {{available}} tiltækum (mark {{limit}} + {{carried}} flutt frá fyrri tímabilum)',
  },
  'budget.warning.overspent_in': {
    title: 'Viðvörun fjárhagsáætlunar',
    message:
      'Fjárhagsáætlunin "{{budgetName}}" hefur náð {{percentUsed}} % af því sem er tiltækt fyrir {{period}}: {{spent}} eytt af {{available}} tiltækum (mark {{limit}} − {{carried}} umframeyðsla fyrri tímabila)',
  },
  'goal.behind': {
    title: '„{{goal}}“ nær ekki dagsetningunni á þessum hraða',
    message:
      'Lagt fyrir á mánuði: {{pace}}, þarf: {{required}}. Spá: {{forecast}}. Markdagur: {{dueDate}}.{{note}}',
  },
  'goal.stalled': {
    title: '„{{goal}}“ vex ekki',
    message:
      'Sparnaðurinn hefur ekki vaxið síðustu heilu mánuði ({{months}}). Þarf á mánuði: {{required}}. Markdagur: {{dueDate}}.{{note}}',
  },
  'goal.not_feasible': {
    title: '„{{goal}}“: dagsetningin er ekki raunhæf',
    message:
      'Þarf á mánuði: {{required}}, laust eftir fjárhagsáætlanir: {{free}}. Markdagur: {{dueDate}}. Þú getur fært dagsetninguna eða lækkað markupphæðina.{{note}}',
  },
  'goal.overdue': {
    title: '„{{goal}}“: dagsetningin er liðin',
    message: 'Markdagurinn var {{dueDate}}. Eftir að spara: {{remaining}}.',
  },
  'monthly.recap': {
    title: '{{month}}: mánuðurinn í stuttu máli',
    message:
      'Tekjur {{income}}, útgjöld {{spent}}, nettó {{net}}. Mest breytt: {{changes}}. Línur sem bíða enn í Review: {{waiting}}.',
  },
  'monthly.recap.plain': {
    title: '{{month}}: mánuðurinn í stuttu máli',
    message:
      'Tekjur {{income}}, útgjöld {{spent}}, nettó {{net}}. Línur sem bíða enn í Review: {{waiting}}.',
  },
  'subscription.detected': {
    title: 'Áskriftir greindar',
    message: 'Fundust endurteknar greiðslur: {{vendors}}',
  },
  'subscription.upcoming': {
    title: 'Komandi áskriftargjöld',
    message: 'Skuldfært fljótlega: {{charges}}',
  },
  'subscription.upcoming.one': {
    title: 'Komandi áskriftargjald',
    message: 'Skuldfært fljótlega: {{charges}}',
  },
  'tax.threshold.warning': {
    title: 'Þröskuldur VSK-skráningar',
    message:
      'Velta hefur náð {{percentUsed}} % af skráningarþröskuldinum {{threshold}} {{currency}}',
  },
  'tax.threshold.reached': {
    title: 'Skráningarþröskuldi náð',
    message: 'Velta hefur náð skráningarþröskuldinum {{threshold}} {{currency}}',
  },
  'tax.deadline.vat': {
    title: 'VSK-skýrsla ({{period}}) á gjalddaga á næstunni',
    message: 'VSK-skýrsla {{period}} ({{range}}) er á gjalddaga {{dueDate}}.',
  },
  'tax.deadline.vat.overdue': {
    title: 'VSK-skýrsla ({{period}}) í vanskilum',
    message: 'Var á gjalddaga {{dueDate}} og hefur ekki verið skilað.',
  },
  'tax.deadline.income': {
    title: 'Skattframtal á gjalddaga á næstunni',
    message: '{{returnName}} fyrir {{taxYear}} er á gjalddaga {{dueDate}}',
  },
  'tax.rates.official': {
    title: 'Opinber VSK-hlutföll eru önnur en þín',
    message:
      'Opinber VSK-hlutföll ({{country}}) eru önnur en þín. Farðu yfir þau í skattastillingum.',
  },
};

const fo: TranslationMap = {
  'rule.matched': {
    title: 'Reglan „{{rule}}“ hóskaði',
    message: '{{payee}}, {{amount}}, konta {{account}}',
  },
  'rule.matched.no_account': {
    title: 'Reglan „{{rule}}“ hóskaði',
    message: '{{payee}}, {{amount}}',
  },
  'rule.matched.more': {
    title: 'Reglan „{{rule}}“ hóskaði',
    message: 'Fleiri nýggjar linjur: {{count}}',
  },
  'subscription.price_changed': {
    title: 'Prísurin á haldinum er broyttur',
    message:
      '{{vendor}}: {{previous}} → {{current}} {{currency}} ({{delta}} fyri hvørja skuldseting, {{yearly}} um árið)',
  },
  'review.waiting': {
    title: 'Postar bíða eftir eftirkanning',
    message: '{{count}} postar bíða í eftirkanningarinnbakkanum',
  },
  'note.mentioned': {
    title: 'Tú varðst nevnd í einum notati',
    message: '{{actorName}} nevndi tær: {{excerpt}}',
  },
  'statement.uploaded': {
    title: 'Kontoúrtøk lagt upp',
    message: '{{actorName}} legði kontoúrtøkið "{{statementName}}" upp',
  },
  'import.committed': {
    title: 'Innflutningur fullfíggjaður',
    message: 'Posteringar, ið {{actorName}} flutti inn: {{transactionCount}}',
  },
  'category.created': {
    title: 'Bólkur stovnaður',
    message: '{{actorName}} stovnaði bólkin "{{categoryName}}"',
  },
  'category.updated': {
    title: 'Bólkur dagførdur',
    message: '{{actorName}} dagførdi bólkin "{{categoryName}}"',
  },
  'category.deleted': {
    title: 'Bólkur strikaður',
    message: '{{actorName}} strikaði bólkin "{{categoryName}}"',
  },
  'member.invited': {
    title: 'Nýggjur limur bodin',
    message: '{{actorName}} bjóðaði {{invitedEmail}}',
  },
  'member.joined': {
    title: 'Limur varð við',
    message: '{{memberName}} varð við í arbeiðsøkinum',
  },
  'data.deleted': {
    title: 'Dátur strikaðar',
    message: '{{actorName}} strikaði {{count}} skrásetingar',
  },
  'workspace.updated': {
    title: 'Innstillingar fyri arbeiðsøki dagførdar',
    message: '{{actorName}} dagførdi innstillingarnar fyri arbeiðsøkið',
  },
  'parsing.error': {
    title: 'Feilur í tólking av kontoúrtøki',
    message: 'Fekk ikki viðgjørt kontoúrtøkið',
  },
  'parsing.error.named': {
    title: 'Feilur í tólking av kontoúrtøki',
    message: 'Fekk ikki viðgjørt kontoúrtøkið "{{statementName}}"',
  },
  'parsing.locked': {
    title: 'Kontoúrtøkið er vardt við loyniorði',
    message: 'Fílan við kontoúrtøkinum er vard við loyniorði. Legg eitt avrit uttan loyniorð upp',
  },
  'parsing.locked.named': {
    title: 'Kontoúrtøkið er vardt við loyniorði',
    message: 'Fílan "{{statementName}}" er vard við loyniorði. Legg eitt avrit uttan loyniorð upp',
  },
  'parsing.damaged': {
    title: 'Fílan við kontoúrtøkinum er skadd',
    message:
      'Fílan við kontoúrtøkinum er skadd og kann ikki lesast. Tak hana niður aftur frá bankanum',
  },
  'parsing.damaged.named': {
    title: 'Fílan við kontoúrtøkinum er skadd',
    message:
      'Fílan "{{statementName}}" er skadd og kann ikki lesast. Tak hana niður aftur frá bankanum',
  },
  'parsing.unreadable': {
    title: 'Fílan við kontoúrtøkinum kann ikki lesast her',
    message:
      'Fílan við kontoúrtøkinum kann ikki lesast her. Lat hana upp í einum øðrum PDF-lesara, til dømis Firefox, prenta hana í eina nýggja PDF og legg ta upp',
  },
  'parsing.unreadable.named': {
    title: 'Fílan við kontoúrtøkinum kann ikki lesast her',
    message:
      'Fílan "{{statementName}}" kann ikki lesast her. Lat hana upp í einum øðrum PDF-lesara, til dømis Firefox, prenta hana í eina nýggja PDF og legg ta upp',
  },
  'import.failed': {
    title: 'Innflutningur miseydnaðist',
    message: 'Innflutningurin endaði við einum feili',
  },
  'backup.failed': {
    title: 'Trygdarritan miseydnaðist',
    message:
      'Ætlaða trygdarritanin av "{{workspace}}" miseydnaðist. Lat stillingarnar fyri trygdarritan upp fyri at síggja hví',
  },
  'import.failed.named': {
    title: 'Innflutningur miseydnaðist',
    message: 'Innflutningur av kontoúrtøkinum "{{statementName}}" miseydnaðist',
  },
  'transactions.uncategorized': {
    title: 'Óbólkaðar posteringar',
    message: '{{count}} posteringar mangla bólk',
  },
  'receipt.uncategorized': {
    title: 'Óbólkað kvittan',
    message: 'Ein kvittan uttan bólk varð funnin',
  },
  'receipt.uncategorized.named': {
    title: 'Óbólkað kvittan',
    message: 'Kvittanin "{{receiptName}}" hevur ongan bólk',
  },
  'payable.marked_paid': {
    title: 'Skuld merkt sum gjaldað',
    message: '{{vendor}} varð merkt sum gjaldað',
  },
  'payable.overdue': {
    title: 'Skuld yvir tíðina',
    message: '{{vendor}}: {{amount}}, gjalddagur var {{dueDate}}',
  },
  'payable.due_soon': {
    title: 'Skuld fellur skjótt',
    message: '{{vendor}}: {{amount}}, gjalddagur {{dueDate}}',
  },
  'budget.exceeded': {
    title: 'Fíggjarætlan yvirstigin',
    message:
      'Fíggjarætlanin "{{budgetName}}" hevur fart yvir markið fyri {{period}}: {{spent}} av {{limit}} brúkt ({{percentUsed}} %)',
  },
  'budget.exceeded.past': {
    title: 'Fíggjarætlanin fór yvir',
    message: 'Fíggjarætlanin "{{budgetName}}" fór yvir markið fyri {{period}}',
  },
  'budget.warning': {
    title: 'Ávaring um fíggjarætlan',
    message:
      'Fíggjarætlanin "{{budgetName}}" hevur nátt {{percentUsed}} % av markinum fyri {{period}}: {{spent}} av {{limit}} brúkt',
  },
  'budget.exceeded.carried_in': {
    title: 'Fíggjarætlan yvirstigin',
    message:
      'Fíggjarætlanin "{{budgetName}}" er yvirstigin fyri {{period}}: {{spent}} brúkt av {{available}} tøkum, {{percentUsed}} % (mark {{limit}} + {{carried}} flutt frá fyrri tíðarskeiðum)',
  },
  'budget.exceeded.overspent_in': {
    title: 'Fíggjarætlan yvirstigin',
    message:
      'Fíggjarætlanin "{{budgetName}}" er yvirstigin fyri {{period}}: {{spent}} brúkt av {{available}} tøkum, {{percentUsed}} % (mark {{limit}} − {{carried}} yvirnýtsla í fyrri tíðarskeiðum)',
  },
  'budget.exceeded.nothing_left': {
    title: 'Fíggjarætlan yvirstigin',
    message:
      'Fíggjarætlanin "{{budgetName}}" hevði einki eftir fyri {{period}}: {{carried}} yvirnýtsla frá fyrri tíðarskeiðum varð flutt og brúkti alt markið {{limit}}. Brúkt: {{spent}}',
  },
  'budget.warning.carried_in': {
    title: 'Ávaring um fíggjarætlan',
    message:
      'Fíggjarætlanin "{{budgetName}}" hevur nátt {{percentUsed}} % av tí, ið er tøkt fyri {{period}}: {{spent}} brúkt av {{available}} tøkum (mark {{limit}} + {{carried}} flutt frá fyrri tíðarskeiðum)',
  },
  'budget.warning.overspent_in': {
    title: 'Ávaring um fíggjarætlan',
    message:
      'Fíggjarætlanin "{{budgetName}}" hevur nátt {{percentUsed}} % av tí, ið er tøkt fyri {{period}}: {{spent}} brúkt av {{available}} tøkum (mark {{limit}} − {{carried}} yvirnýtsla í fyrri tíðarskeiðum)',
  },
  'goal.behind': {
    title: '„{{goal}}“ røkkur ikki dagfestingini við hesi ferð',
    message:
      'Lagt til síðis um mánaðin: {{pace}}, tørvur: {{required}}. Forsøgn: {{forecast}}. Máldagur: {{dueDate}}.{{note}}',
  },
  'goal.stalled': {
    title: '„{{goal}}“ veksur ikki',
    message:
      'Uppsparingin er ikki vaksin seinastu heilu mánaðirnar ({{months}}). Tørvur um mánaðin: {{required}}. Máldagur: {{dueDate}}.{{note}}',
  },
  'goal.not_feasible': {
    title: '„{{goal}}“: dagfestingin er ikki realistisk',
    message:
      'Tørvur um mánaðin: {{required}}, tøkt eftir fíggjarætlanir: {{free}}. Máldagur: {{dueDate}}. Tú kanst flyta dagfestingina ella lækka málupphæddina.{{note}}',
  },
  'goal.overdue': {
    title: '„{{goal}}“: dagfestingin er farin',
    message: 'Máldagurin var {{dueDate}}. Eftir at spara: {{remaining}}.',
  },
  'monthly.recap': {
    title: '{{month}}: mánaðin í stuttum',
    message:
      'Inntøkur {{income}}, útreiðslur {{spent}}, netto {{net}}. Mest broytt: {{changes}}. Linjur sum enn bíða í Review: {{waiting}}.',
  },
  'monthly.recap.plain': {
    title: '{{month}}: mánaðin í stuttum',
    message:
      'Inntøkur {{income}}, útreiðslur {{spent}}, netto {{net}}. Linjur sum enn bíða í Review: {{waiting}}.',
  },
  'subscription.detected': {
    title: 'Hald funnin',
    message: 'Funnar endurtaknar gjaldingar: {{vendors}}',
  },
  'subscription.upcoming': {
    title: 'Komandi haldsgjøld',
    message: 'Verður trekt skjótt: {{charges}}',
  },
  'subscription.upcoming.one': {
    title: 'Komandi haldsgjald',
    message: 'Verður trekt skjótt: {{charges}}',
  },
  'tax.threshold.warning': {
    title: 'Mark fyri MVG-skráseting',
    message:
      'Umsetningurin hevur nátt {{percentUsed}} % av skrásetingarmarkinum {{threshold}} {{currency}}',
  },
  'tax.threshold.reached': {
    title: 'Skrásetingarmarkið er nátt',
    message: 'Umsetningurin hevur nátt skrásetingarmarkinum {{threshold}} {{currency}}',
  },
  'tax.deadline.vat': {
    title: 'MVG-frágreiðing ({{period}}) fellur skjótt',
    message: 'MVG-frágreiðingin {{period}} ({{range}}) fellur {{dueDate}}.',
  },
  'tax.deadline.vat.overdue': {
    title: 'MVG-frágreiðing ({{period}}) er yvir tíðina',
    message: 'Skuldi verið latin inn {{dueDate}} og er ikki latin inn.',
  },
  'tax.deadline.income': {
    title: 'Skattframtal fellur skjótt',
    message: '{{returnName}} fyri {{taxYear}} fellur {{dueDate}}',
  },
  'tax.rates.official': {
    title: 'Almennir MVG-satsar víkja frá tínum',
    message:
      'Almennu MVG-satsarnir ({{country}}) víkja frá tínum. Kanna teir í skattastillingunum.',
  },
};

const cs: TranslationMap = {
  'rule.matched': {
    title: 'Uplatnilo se pravidlo „{{rule}}“',
    message: '{{payee}}, {{amount}}, účet {{account}}',
  },
  'rule.matched.no_account': {
    title: 'Uplatnilo se pravidlo „{{rule}}“',
    message: '{{payee}}, {{amount}}',
  },
  'rule.matched.more': {
    title: 'Uplatnilo se pravidlo „{{rule}}“',
    message: 'Další nové řádky: {{count}}',
  },
  'subscription.price_changed': {
    title: 'Cena předplatného se změnila',
    message:
      '{{vendor}}: {{previous}} → {{current}} {{currency}} ({{delta}} za platbu, {{yearly}} ročně)',
  },
  'review.waiting': {
    title: 'Položky čekají na kontrolu',
    message: '{{count}} položek čeká ve schránce ke kontrole',
  },
  'note.mentioned': {
    title: 'Byli jste zmíněni v poznámce',
    message: '{{actorName}} vás zmínil: {{excerpt}}',
  },
  'statement.uploaded': {
    title: 'Výpis nahrán',
    message: '{{actorName}} nahrál výpis "{{statementName}}"',
  },
  'import.committed': {
    title: 'Import dokončen',
    message: 'Transakce importované uživatelem {{actorName}}: {{transactionCount}}',
  },
  'category.created': {
    title: 'Kategorie vytvořena',
    message: '{{actorName}} vytvořil kategorii "{{categoryName}}"',
  },
  'category.updated': {
    title: 'Kategorie upravena',
    message: '{{actorName}} upravil kategorii "{{categoryName}}"',
  },
  'category.deleted': {
    title: 'Kategorie smazána',
    message: '{{actorName}} smazal kategorii "{{categoryName}}"',
  },
  'member.invited': {
    title: 'Pozvání nového člena',
    message: '{{actorName}} pozval {{invitedEmail}}',
  },
  'member.joined': {
    title: 'Člen se připojil',
    message: '{{memberName}} se připojil k pracovnímu prostoru',
  },
  'data.deleted': {
    title: 'Data smazána',
    message: '{{actorName}} smazal {{count}} záznamů',
  },
  'workspace.updated': {
    title: 'Nastavení pracovního prostoru upraveno',
    message: '{{actorName}} upravil nastavení pracovního prostoru',
  },
  'parsing.error': {
    title: 'Chyba zpracování výpisu',
    message: 'Výpis se nepodařilo zpracovat',
  },
  'parsing.error.named': {
    title: 'Chyba zpracování výpisu',
    message: 'Výpis "{{statementName}}" se nepodařilo zpracovat',
  },
  'parsing.locked': {
    title: 'Výpis chráněný heslem',
    message: 'Soubor výpisu je chráněn heslem. Nahrajte kopii bez hesla',
  },
  'parsing.locked.named': {
    title: 'Výpis chráněný heslem',
    message: 'Soubor "{{statementName}}" je chráněn heslem. Nahrajte kopii bez hesla',
  },
  'parsing.damaged': {
    title: 'Soubor výpisu je poškozený',
    message: 'Soubor výpisu je poškozený a nelze ho přečíst. Stáhněte si ho znovu ze své banky',
  },
  'parsing.damaged.named': {
    title: 'Soubor výpisu je poškozený',
    message:
      'Soubor "{{statementName}}" je poškozený a nelze ho přečíst. Stáhněte si ho znovu ze své banky',
  },
  'parsing.unreadable': {
    title: 'Soubor výpisu zde nelze přečíst',
    message:
      'Soubor výpisu zde nelze přečíst. Otevřete ho v jiném prohlížeči PDF, třeba ve Firefoxu, vytiskněte do nového PDF a nahrajte ten',
  },
  'parsing.unreadable.named': {
    title: 'Soubor výpisu zde nelze přečíst',
    message:
      'Soubor "{{statementName}}" zde nelze přečíst. Otevřete ho v jiném prohlížeči PDF, třeba ve Firefoxu, vytiskněte do nového PDF a nahrajte ten',
  },
  'import.failed': {
    title: 'Import se nezdařil',
    message: 'Import skončil chybou',
  },
  'backup.failed': {
    title: 'Záloha selhala',
    message:
      'Plánovaná záloha „{{workspace}}“ selhala. Otevřete nastavení zálohování a podívejte se proč',
  },
  'import.failed.named': {
    title: 'Import se nezdařil',
    message: 'Import výpisu "{{statementName}}" se nezdařil',
  },
  'transactions.uncategorized': {
    title: 'Transakce bez kategorie',
    message: '{{count}} transakcí potřebuje kategorii',
  },
  'receipt.uncategorized': {
    title: 'Účtenka bez kategorie',
    message: 'Byla nalezena účtenka bez kategorie',
  },
  'receipt.uncategorized.named': {
    title: 'Účtenka bez kategorie',
    message: 'Účtenka "{{receiptName}}" nemá kategorii',
  },
  'payable.marked_paid': {
    title: 'Závazek označen jako zaplacený',
    message: '{{vendor}} byl označen jako zaplacený',
  },
  'payable.overdue': {
    title: 'Závazek po splatnosti',
    message: '{{vendor}}: {{amount}} bylo splatné {{dueDate}}',
  },
  'payable.due_soon': {
    title: 'Závazek je brzy splatný',
    message: '{{vendor}}: {{amount}} je splatné {{dueDate}}',
  },
  'budget.exceeded': {
    title: 'Rozpočet překročen',
    message:
      'Rozpočet "{{budgetName}}" překročil limit za {{period}}: utraceno {{spent}} z {{limit}} ({{percentUsed}} %)',
  },
  'budget.exceeded.past': {
    title: 'Rozpočet byl překročen',
    message: 'Rozpočet "{{budgetName}}" překročil limit za {{period}}',
  },
  'budget.warning': {
    title: 'Upozornění rozpočtu',
    message:
      'Rozpočet "{{budgetName}}" dosáhl {{percentUsed}} % limitu za {{period}}: utraceno {{spent}} z {{limit}}',
  },
  'budget.exceeded.carried_in': {
    title: 'Rozpočet překročen',
    message:
      'Rozpočet "{{budgetName}}" je za {{period}} překročen: utraceno {{spent}} z dostupných {{available}}, {{percentUsed}} % (limit {{limit}} + {{carried}} převedeno z předchozích období)',
  },
  'budget.exceeded.overspent_in': {
    title: 'Rozpočet překročen',
    message:
      'Rozpočet "{{budgetName}}" je za {{period}} překročen: utraceno {{spent}} z dostupných {{available}}, {{percentUsed}} % (limit {{limit}} − {{carried}} přečerpání z předchozích období)',
  },
  'budget.exceeded.nothing_left': {
    title: 'Rozpočet překročen',
    message:
      'V rozpočtu "{{budgetName}}" na {{period}} nezbylo nic: přečerpání {{carried}} z předchozích období se převedlo a vyčerpalo limit {{limit}}. Utraceno: {{spent}}',
  },
  'budget.warning.carried_in': {
    title: 'Upozornění rozpočtu',
    message:
      'Rozpočet "{{budgetName}}" dosáhl {{percentUsed}} % dostupné částky za {{period}}: utraceno {{spent}} z dostupných {{available}} (limit {{limit}} + {{carried}} převedeno z předchozích období)',
  },
  'budget.warning.overspent_in': {
    title: 'Upozornění rozpočtu',
    message:
      'Rozpočet "{{budgetName}}" dosáhl {{percentUsed}} % dostupné částky za {{period}}: utraceno {{spent}} z dostupných {{available}} (limit {{limit}} − {{carried}} přečerpání z předchozích období)',
  },
  'goal.behind': {
    title: '„{{goal}}“ tímto tempem termín nestihne',
    message:
      'Odloženo měsíčně: {{pace}}, potřeba: {{required}}. Prognóza: {{forecast}}. Termín: {{dueDate}}.{{note}}',
  },
  'goal.stalled': {
    title: '„{{goal}}“ neroste',
    message:
      'Za poslední celé měsíce ({{months}}) úspory nevzrostly. Potřeba měsíčně: {{required}}. Termín: {{dueDate}}.{{note}}',
  },
  'goal.not_feasible': {
    title: '„{{goal}}“: termín není reálný',
    message:
      'Potřeba měsíčně: {{required}}, volné po rozpočtech: {{free}}. Termín: {{dueDate}}. Můžete posunout termín nebo snížit cílovou částku.{{note}}',
  },
  'goal.overdue': {
    title: '„{{goal}}“: termín uplynul',
    message: 'Termín byl {{dueDate}}. Zbývá naspořit: {{remaining}}.',
  },
  'monthly.recap': {
    title: '{{month}}: váš měsíc ve zkratce',
    message:
      'Příjmy {{income}}, výdaje {{spent}}, bilance {{net}}. Nejvíc se změnily: {{changes}}. Řádky stále čekající v Review: {{waiting}}.',
  },
  'monthly.recap.plain': {
    title: '{{month}}: váš měsíc ve zkratce',
    message:
      'Příjmy {{income}}, výdaje {{spent}}, bilance {{net}}. Řádky stále čekající v Review: {{waiting}}.',
  },
  'subscription.detected': {
    title: 'Zjištěno předplatné',
    message: 'Nalezeny opakované platby: {{vendors}}',
  },
  'subscription.upcoming': {
    title: 'Blížící se platby předplatného',
    message: 'Brzy k úhradě: {{charges}}',
  },
  'subscription.upcoming.one': {
    title: 'Blížící se platba předplatného',
    message: 'Brzy k úhradě: {{charges}}',
  },
  'tax.threshold.warning': {
    title: 'Limit pro registraci k DPH',
    message: 'Obrat dosáhl {{percentUsed}} % registračního limitu {{threshold}} {{currency}}',
  },
  'tax.threshold.reached': {
    title: 'Registrační limit dosažen',
    message: 'Obrat dosáhl registračního limitu {{threshold}} {{currency}}',
  },
  'tax.deadline.vat': {
    title: 'Přiznání k DPH za {{period}} je brzy splatné',
    message: 'Přiznání k DPH za {{period}} ({{range}}) je splatné {{dueDate}}.',
  },
  'tax.deadline.vat.overdue': {
    title: 'Přiznání k DPH za {{period}} po splatnosti',
    message: 'Bylo splatné {{dueDate}} a není podané.',
  },
  'tax.deadline.income': {
    title: 'Daňové přiznání k dani z příjmů je brzy splatné',
    message: '{{returnName}} za {{taxYear}} je splatné {{dueDate}}',
  },
  'tax.rates.official': {
    title: 'Oficiální sazby DPH se liší od vašich',
    message:
      'Oficiální sazby DPH ({{country}}) se liší od vašich. Zkontrolujte je v daňovém nastavení.',
  },
};

const bg: TranslationMap = {
  'rule.matched': {
    title: 'Задейства се правилото „{{rule}}“',
    message: '{{payee}}, {{amount}}, сметка {{account}}',
  },
  'rule.matched.no_account': {
    title: 'Задейства се правилото „{{rule}}“',
    message: '{{payee}}, {{amount}}',
  },
  'rule.matched.more': {
    title: 'Задейства се правилото „{{rule}}“',
    message: 'Още нови редове: {{count}}',
  },
  'subscription.price_changed': {
    title: 'Цената на абонамента се промени',
    message:
      '{{vendor}}: {{previous}} → {{current}} {{currency}} ({{delta}} на плащане, {{yearly}} годишно)',
  },
  'review.waiting': {
    title: 'Записи чакат преглед',
    message: '{{count}} записа чакат в кутията за преглед',
  },
  'note.mentioned': {
    title: 'Споменаха ви в бележка',
    message: '{{actorName}} ви спомена: {{excerpt}}',
  },
  'statement.uploaded': {
    title: 'Извлечението е качено',
    message: '{{actorName}} качи извлечението "{{statementName}}"',
  },
  'import.committed': {
    title: 'Импортът е завършен',
    message: 'Транзакции, импортирани от {{actorName}}: {{transactionCount}}',
  },
  'category.created': {
    title: 'Категорията е създадена',
    message: '{{actorName}} създаде категорията "{{categoryName}}"',
  },
  'category.updated': {
    title: 'Категорията е обновена',
    message: '{{actorName}} обнови категорията "{{categoryName}}"',
  },
  'category.deleted': {
    title: 'Категорията е изтрита',
    message: '{{actorName}} изтри категорията "{{categoryName}}"',
  },
  'member.invited': {
    title: 'Поканен е нов участник',
    message: '{{actorName}} покани {{invitedEmail}}',
  },
  'member.joined': {
    title: 'Участник се присъедини',
    message: '{{memberName}} се присъедини към работното пространство',
  },
  'data.deleted': {
    title: 'Данни са изтрити',
    message: '{{actorName}} изтри {{count}} записа',
  },
  'workspace.updated': {
    title: 'Настройките на работното пространство са обновени',
    message: '{{actorName}} обнови настройките на работното пространство',
  },
  'parsing.error': {
    title: 'Грешка при разчитане на извлечение',
    message: 'Извлечението не можа да бъде обработено',
  },
  'parsing.error.named': {
    title: 'Грешка при разчитане на извлечение',
    message: 'Извлечението "{{statementName}}" не можа да бъде обработено',
  },
  'parsing.locked': {
    title: 'Извлечението е защитено с парола',
    message: 'Файлът на извлечението е защитен с парола. Качете копие без парола',
  },
  'parsing.locked.named': {
    title: 'Извлечението е защитено с парола',
    message: 'Файлът "{{statementName}}" е защитен с парола. Качете копие без парола',
  },
  'parsing.damaged': {
    title: 'Файлът на извлечението е повреден',
    message:
      'Файлът на извлечението е повреден и не може да бъде прочетен. Изтеглете го отново от банката си',
  },
  'parsing.damaged.named': {
    title: 'Файлът на извлечението е повреден',
    message:
      'Файлът "{{statementName}}" е повреден и не може да бъде прочетен. Изтеглете го отново от банката си',
  },
  'parsing.unreadable': {
    title: 'Файлът на извлечението не може да се прочете тук',
    message:
      'Файлът на извлечението не може да бъде прочетен тук. Отворете го в друга програма за PDF, например Firefox, отпечатайте го в нов PDF и качете него',
  },
  'parsing.unreadable.named': {
    title: 'Файлът на извлечението не може да се прочете тук',
    message:
      'Файлът "{{statementName}}" не може да бъде прочетен тук. Отворете го в друга програма за PDF, например Firefox, отпечатайте го в нов PDF и качете него',
  },
  'import.failed': {
    title: 'Импортът се провали',
    message: 'Импортът завърши с грешка',
  },
  'backup.failed': {
    title: 'Резервното копие не успя',
    message:
      'Планираното резервно копие на „{{workspace}}“ не успя. Отворете настройките за резервни копия, за да видите защо',
  },
  'import.failed.named': {
    title: 'Импортът се провали',
    message: 'Импортът на извлечението "{{statementName}}" се провали',
  },
  'transactions.uncategorized': {
    title: 'Транзакции без категория',
    message: '{{count}} транзакции се нуждаят от категория',
  },
  'receipt.uncategorized': {
    title: 'Касова бележка без категория',
    message: 'Намерена е бележка без категория',
  },
  'receipt.uncategorized.named': {
    title: 'Касова бележка без категория',
    message: 'Бележката "{{receiptName}}" е без категория',
  },
  'payable.marked_paid': {
    title: 'Задължението е отбелязано като платено',
    message: '{{vendor}} беше отбелязано като платено',
  },
  'payable.overdue': {
    title: 'Просрочено задължение',
    message: '{{vendor}}: {{amount}}, падежът беше {{dueDate}}',
  },
  'payable.due_soon': {
    title: 'Задължение с близък срок',
    message: '{{vendor}}: {{amount}}, падеж {{dueDate}}',
  },
  'budget.exceeded': {
    title: 'Бюджетът е надвишен',
    message:
      'Бюджетът "{{budgetName}}" надвиши лимита си за {{period}}: похарчени {{spent}} от {{limit}} ({{percentUsed}} %)',
  },
  'budget.exceeded.past': {
    title: 'Бюджетът беше надвишен',
    message: 'Бюджетът "{{budgetName}}" надвиши лимита си за {{period}}',
  },
  'budget.warning': {
    title: 'Предупреждение за бюджет',
    message:
      'Бюджетът "{{budgetName}}" достигна {{percentUsed}} % от лимита си за {{period}}: похарчени {{spent}} от {{limit}}',
  },
  'budget.exceeded.carried_in': {
    title: 'Бюджетът е надвишен',
    message:
      'Бюджетът "{{budgetName}}" е надвишен за {{period}}: похарчени {{spent}} от налични {{available}}, {{percentUsed}} % (лимит {{limit}} + {{carried}}, прехвърлени от предишни периоди)',
  },
  'budget.exceeded.overspent_in': {
    title: 'Бюджетът е надвишен',
    message:
      'Бюджетът "{{budgetName}}" е надвишен за {{period}}: похарчени {{spent}} от налични {{available}}, {{percentUsed}} % (лимит {{limit}} − {{carried}} преразход от предишни периоди)',
  },
  'budget.exceeded.nothing_left': {
    title: 'Бюджетът е надвишен',
    message:
      'В бюджета "{{budgetName}}" не остана нищо за {{period}}: преразходът от предишни периоди ({{carried}}) беше прехвърлен и изчерпа лимита от {{limit}}. Похарчени: {{spent}}',
  },
  'budget.warning.carried_in': {
    title: 'Предупреждение за бюджет',
    message:
      'Бюджетът "{{budgetName}}" достигна {{percentUsed}} % от наличното за {{period}}: похарчени {{spent}} от налични {{available}} (лимит {{limit}} + {{carried}}, прехвърлени от предишни периоди)',
  },
  'budget.warning.overspent_in': {
    title: 'Предупреждение за бюджет',
    message:
      'Бюджетът "{{budgetName}}" достигна {{percentUsed}} % от наличното за {{period}}: похарчени {{spent}} от налични {{available}} (лимит {{limit}} − {{carried}} преразход от предишни периоди)',
  },
  'goal.behind': {
    title: '„{{goal}}“: с това темпо няма да успее навреме',
    message:
      'Заделяни на месец: {{pace}}, нужни: {{required}}. Прогноза: {{forecast}}. Срок: {{dueDate}}.{{note}}',
  },
  'goal.stalled': {
    title: '„{{goal}}“ не расте',
    message:
      'През последните пълни месеци ({{months}}) спестяванията не са нараснали. Нужни на месец: {{required}}. Срок: {{dueDate}}.{{note}}',
  },
  'goal.not_feasible': {
    title: '„{{goal}}“: срокът не е реалистичен',
    message:
      'Нужни на месец: {{required}}, свободни след бюджетите: {{free}}. Срок: {{dueDate}}. Можете да преместите срока или да намалите сумата на целта.{{note}}',
  },
  'goal.overdue': {
    title: '„{{goal}}“: срокът изтече',
    message: 'Срокът беше {{dueDate}}. Остава да се спестят: {{remaining}}.',
  },
  'monthly.recap': {
    title: '{{month}}: вашият месец накратко',
    message:
      'Приходи {{income}}, разходи {{spent}}, баланс {{net}}. Най-много се промениха: {{changes}}. Редове, които още чакат в Review: {{waiting}}.',
  },
  'monthly.recap.plain': {
    title: '{{month}}: вашият месец накратко',
    message:
      'Приходи {{income}}, разходи {{spent}}, баланс {{net}}. Редове, които още чакат в Review: {{waiting}}.',
  },
  'subscription.detected': {
    title: 'Открити са абонаменти',
    message: 'Намерени повтарящи се плащания: {{vendors}}',
  },
  'subscription.upcoming': {
    title: 'Предстоящи плащания по абонаменти',
    message: 'Предстои таксуване: {{charges}}',
  },
  'subscription.upcoming.one': {
    title: 'Предстоящо плащане по абонамент',
    message: 'Предстои таксуване: {{charges}}',
  },
  'tax.threshold.warning': {
    title: 'Праг за регистрация по ДДС',
    message:
      'Оборотът достигна {{percentUsed}} % от прага за регистрация {{threshold}} {{currency}}',
  },
  'tax.threshold.reached': {
    title: 'Прагът за регистрация е достигнат',
    message: 'Оборотът достигна прага за регистрация {{threshold}} {{currency}}',
  },
  'tax.deadline.vat': {
    title: 'Декларацията по ДДС за {{period}} скоро изтича',
    message: 'Декларацията по ДДС за {{period}} ({{range}}) трябва да се подаде до {{dueDate}}.',
  },
  'tax.deadline.vat.overdue': {
    title: 'Декларацията по ДДС за {{period}} е просрочена',
    message: 'Срокът беше {{dueDate}} и не е подадена.',
  },
  'tax.deadline.income': {
    title: 'Данъчната декларация за доходите скоро изтича',
    message: '{{returnName}} за {{taxYear}} трябва да се подаде до {{dueDate}}',
  },
  'tax.rates.official': {
    title: 'Официалните ставки на ДДС се различават от вашите',
    message:
      'Официалните ставки на ДДС ({{country}}) се различават от вашите. Проверете ги в данъчните настройки.',
  },
};

const hr: TranslationMap = {
  'rule.matched': {
    title: 'Primijenjeno je pravilo „{{rule}}”',
    message: '{{payee}}, {{amount}}, račun {{account}}',
  },
  'rule.matched.no_account': {
    title: 'Primijenjeno je pravilo „{{rule}}”',
    message: '{{payee}}, {{amount}}',
  },
  'rule.matched.more': {
    title: 'Primijenjeno je pravilo „{{rule}}”',
    message: 'Još novih redaka: {{count}}',
  },
  'subscription.price_changed': {
    title: 'Cijena pretplate se promijenila',
    message:
      '{{vendor}}: {{previous}} → {{current}} {{currency}} ({{delta}} po terećenju, {{yearly}} godišnje)',
  },
  'review.waiting': {
    title: 'Stavke čekaju pregled',
    message: '{{count}} stavki čeka u sandučiću za pregled',
  },
  'note.mentioned': {
    title: 'Spomenuti ste u bilješci',
    message: '{{actorName}} vas je spomenuo: {{excerpt}}',
  },
  'statement.uploaded': {
    title: 'Izvod je prenesen',
    message: '{{actorName}} je prenio izvod "{{statementName}}"',
  },
  'import.committed': {
    title: 'Uvoz je dovršen',
    message: 'Transakcije koje je uvezao {{actorName}}: {{transactionCount}}',
  },
  'category.created': {
    title: 'Kategorija je napravljena',
    message: '{{actorName}} je napravio kategoriju "{{categoryName}}"',
  },
  'category.updated': {
    title: 'Kategorija je ažurirana',
    message: '{{actorName}} je ažurirao kategoriju "{{categoryName}}"',
  },
  'category.deleted': {
    title: 'Kategorija je izbrisana',
    message: '{{actorName}} je izbrisao kategoriju "{{categoryName}}"',
  },
  'member.invited': {
    title: 'Pozvan je novi član',
    message: '{{actorName}} je pozvao {{invitedEmail}}',
  },
  'member.joined': {
    title: 'Član se pridružio',
    message: '{{memberName}} se pridružio radnom prostoru',
  },
  'data.deleted': {
    title: 'Podaci su izbrisani',
    message: '{{actorName}} je izbrisao {{count}} zapisa',
  },
  'workspace.updated': {
    title: 'Postavke radnog prostora su ažurirane',
    message: '{{actorName}} je ažurirao postavke radnog prostora',
  },
  'parsing.error': {
    title: 'Pogreška obrade izvoda',
    message: 'Izvod nije bilo moguće obraditi',
  },
  'parsing.error.named': {
    title: 'Pogreška obrade izvoda',
    message: 'Izvod "{{statementName}}" nije bilo moguće obraditi',
  },
  'parsing.locked': {
    title: 'Izvod zaštićen lozinkom',
    message: 'Datoteka izvoda zaštićena je lozinkom. Prenesite kopiju bez lozinke',
  },
  'parsing.locked.named': {
    title: 'Izvod zaštićen lozinkom',
    message: 'Datoteka "{{statementName}}" zaštićena je lozinkom. Prenesite kopiju bez lozinke',
  },
  'parsing.damaged': {
    title: 'Datoteka izvoda je oštećena',
    message:
      'Datoteka izvoda je oštećena i ne može se pročitati. Ponovno je preuzmite iz svoje banke',
  },
  'parsing.damaged.named': {
    title: 'Datoteka izvoda je oštećena',
    message:
      'Datoteka "{{statementName}}" je oštećena i ne može se pročitati. Ponovno je preuzmite iz svoje banke',
  },
  'parsing.unreadable': {
    title: 'Datoteka izvoda ne može se ovdje pročitati',
    message:
      'Datoteka izvoda ne može se ovdje pročitati. Otvorite je u drugom pregledniku PDF-a, npr. u Firefoxu, ispišite je u novi PDF i prenesite taj',
  },
  'parsing.unreadable.named': {
    title: 'Datoteka izvoda ne može se ovdje pročitati',
    message:
      'Datoteka "{{statementName}}" ne može se ovdje pročitati. Otvorite je u drugom pregledniku PDF-a, npr. u Firefoxu, ispišite je u novi PDF i prenesite taj',
  },
  'import.failed': {
    title: 'Uvoz nije uspio',
    message: 'Uvoz je završio pogreškom',
  },
  'backup.failed': {
    title: 'Sigurnosna kopija nije uspjela',
    message:
      'Zakazana sigurnosna kopija „{{workspace}}” nije uspjela. Otvorite postavke sigurnosnog kopiranja da vidite zašto',
  },
  'import.failed.named': {
    title: 'Uvoz nije uspio',
    message: 'Uvoz izvoda "{{statementName}}" nije uspio',
  },
  'transactions.uncategorized': {
    title: 'Transakcije bez kategorije',
    message: '{{count}} transakcija treba kategoriju',
  },
  'receipt.uncategorized': {
    title: 'Račun bez kategorije',
    message: 'Nađen je račun bez kategorije',
  },
  'receipt.uncategorized.named': {
    title: 'Račun bez kategorije',
    message: 'Račun "{{receiptName}}" nema kategoriju',
  },
  'payable.marked_paid': {
    title: 'Obveza označena kao plaćena',
    message: '{{vendor}} je označen kao plaćen',
  },
  'payable.overdue': {
    title: 'Dospjela obveza',
    message: '{{vendor}}: {{amount}}, dospijeće je bilo {{dueDate}}',
  },
  'payable.due_soon': {
    title: 'Obveza dospijeva uskoro',
    message: '{{vendor}}: {{amount}}, dospijeće {{dueDate}}',
  },
  'budget.exceeded': {
    title: 'Proračun je prekoračen',
    message:
      'Proračun "{{budgetName}}" prekoračio je ograničenje za {{period}}: potrošeno {{spent}} od {{limit}} ({{percentUsed}} %)',
  },
  'budget.exceeded.past': {
    title: 'Proračun je bio prekoračen',
    message: 'Proračun "{{budgetName}}" prekoračio je ograničenje za {{period}}',
  },
  'budget.warning': {
    title: 'Upozorenje proračuna',
    message:
      'Proračun "{{budgetName}}" dosegao je {{percentUsed}} % ograničenja za {{period}}: potrošeno {{spent}} od {{limit}}',
  },
  'budget.exceeded.carried_in': {
    title: 'Proračun je prekoračen',
    message:
      'Proračun "{{budgetName}}" prekoračen je za {{period}}: potrošeno {{spent}} od dostupnih {{available}}, {{percentUsed}} % (ograničenje {{limit}} + {{carried}} preneseno iz prethodnih razdoblja)',
  },
  'budget.exceeded.overspent_in': {
    title: 'Proračun je prekoračen',
    message:
      'Proračun "{{budgetName}}" prekoračen je za {{period}}: potrošeno {{spent}} od dostupnih {{available}}, {{percentUsed}} % (ograničenje {{limit}} − {{carried}} prekoračenja iz prethodnih razdoblja)',
  },
  'budget.exceeded.nothing_left': {
    title: 'Proračun je prekoračen',
    message:
      'Proračunu "{{budgetName}}" za {{period}} nije ostalo ništa: prekoračenje od {{carried}} iz prethodnih razdoblja preneseno je i potrošilo cijelo ograničenje od {{limit}}. Potrošeno: {{spent}}',
  },
  'budget.warning.carried_in': {
    title: 'Upozorenje proračuna',
    message:
      'Proračun "{{budgetName}}" dosegao je {{percentUsed}} % dostupnog za {{period}}: potrošeno {{spent}} od dostupnih {{available}} (ograničenje {{limit}} + {{carried}} preneseno iz prethodnih razdoblja)',
  },
  'budget.warning.overspent_in': {
    title: 'Upozorenje proračuna',
    message:
      'Proračun "{{budgetName}}" dosegao je {{percentUsed}} % dostupnog za {{period}}: potrošeno {{spent}} od dostupnih {{available}} (ograničenje {{limit}} − {{carried}} prekoračenja iz prethodnih razdoblja)',
  },
  'goal.behind': {
    title: '„{{goal}}“ ovim tempom neće stići na vrijeme',
    message:
      'Odvojeno mjesečno: {{pace}}, potrebno: {{required}}. Prognoza: {{forecast}}. Rok: {{dueDate}}.{{note}}',
  },
  'goal.stalled': {
    title: '„{{goal}}“ ne raste',
    message:
      'U zadnjim punim mjesecima ({{months}}) ušteđevina nije porasla. Potrebno mjesečno: {{required}}. Rok: {{dueDate}}.{{note}}',
  },
  'goal.not_feasible': {
    title: '„{{goal}}“: rok nije realan',
    message:
      'Potrebno mjesečno: {{required}}, slobodno nakon proračuna: {{free}}. Rok: {{dueDate}}. Možete pomaknuti rok ili smanjiti ciljni iznos.{{note}}',
  },
  'goal.overdue': {
    title: '„{{goal}}“: rok je prošao',
    message: 'Rok je bio {{dueDate}}. Preostalo za uštedjeti: {{remaining}}.',
  },
  'monthly.recap': {
    title: '{{month}}: vaš mjesec ukratko',
    message:
      'Prihodi {{income}}, troškovi {{spent}}, saldo {{net}}. Najviše se promijenilo: {{changes}}. Redaka koji još čekaju u Review: {{waiting}}.',
  },
  'monthly.recap.plain': {
    title: '{{month}}: vaš mjesec ukratko',
    message:
      'Prihodi {{income}}, troškovi {{spent}}, saldo {{net}}. Redaka koji još čekaju u Review: {{waiting}}.',
  },
  'subscription.detected': {
    title: 'Otkrivene pretplate',
    message: 'Nađena ponavljajuća plaćanja: {{vendors}}',
  },
  'subscription.upcoming': {
    title: 'Predstojeće naplate pretplata',
    message: 'Uskoro se naplaćuje: {{charges}}',
  },
  'subscription.upcoming.one': {
    title: 'Predstojeća naplata pretplate',
    message: 'Uskoro se naplaćuje: {{charges}}',
  },
  'tax.threshold.warning': {
    title: 'Prag za registraciju PDV-a',
    message: 'Promet je dosegao {{percentUsed}} % praga za registraciju {{threshold}} {{currency}}',
  },
  'tax.threshold.reached': {
    title: 'Prag za registraciju je dosegnut',
    message: 'Promet je dosegao prag za registraciju {{threshold}} {{currency}}',
  },
  'tax.deadline.vat': {
    title: 'Prijava PDV-a za {{period}} uskoro dospijeva',
    message: 'Prijava PDV-a za {{period}} ({{range}}) dospijeva {{dueDate}}.',
  },
  'tax.deadline.vat.overdue': {
    title: 'Prijava PDV-a za {{period}} je dospjela',
    message: 'Dospjela je {{dueDate}} i nije predana.',
  },
  'tax.deadline.income': {
    title: 'Porezna prijava uskoro dospijeva',
    message: '{{returnName}} za {{taxYear}} dospijeva {{dueDate}}',
  },
  'tax.rates.official': {
    title: 'Službene stope PDV-a razlikuju se od vaših',
    message:
      'Službene stope PDV-a ({{country}}) razlikuju se od vaših. Provjerite ih u poreznim postavkama.',
  },
};

const sr: TranslationMap = {
  'rule.matched': {
    title: 'Примењено је правило „{{rule}}”',
    message: '{{payee}}, {{amount}}, рачун {{account}}',
  },
  'rule.matched.no_account': {
    title: 'Примењено је правило „{{rule}}”',
    message: '{{payee}}, {{amount}}',
  },
  'rule.matched.more': {
    title: 'Примењено је правило „{{rule}}”',
    message: 'Још нових редова: {{count}}',
  },
  'subscription.price_changed': {
    title: 'Цена претплате се променила',
    message:
      '{{vendor}}: {{previous}} → {{current}} {{currency}} ({{delta}} по задужењу, {{yearly}} годишње)',
  },
  'review.waiting': {
    title: 'Ставке чекају преглед',
    message: '{{count}} ставки чека у сандучету за преглед',
  },
  'note.mentioned': {
    title: 'Поменути сте у белешци',
    message: '{{actorName}} вас је поменуо: {{excerpt}}',
  },
  'statement.uploaded': {
    title: 'Извод је пренет',
    message: '{{actorName}} је пренео извод "{{statementName}}"',
  },
  'import.committed': {
    title: 'Увоз је завршен',
    message: 'Трансакције које је увезао {{actorName}}: {{transactionCount}}',
  },
  'category.created': {
    title: 'Категорија је направљена',
    message: '{{actorName}} је направио категорију "{{categoryName}}"',
  },
  'category.updated': {
    title: 'Категорија је ажурирана',
    message: '{{actorName}} је ажурирао категорију "{{categoryName}}"',
  },
  'category.deleted': {
    title: 'Категорија је избрисана',
    message: '{{actorName}} је избрисао категорију "{{categoryName}}"',
  },
  'member.invited': {
    title: 'Позван је нови члан',
    message: '{{actorName}} је позвао {{invitedEmail}}',
  },
  'member.joined': {
    title: 'Члан се придружио',
    message: '{{memberName}} се придружио радном простору',
  },
  'data.deleted': {
    title: 'Подаци су избрисани',
    message: '{{actorName}} је избрисао {{count}} записа',
  },
  'workspace.updated': {
    title: 'Подешавања радног простора су ажурирана',
    message: '{{actorName}} је ажурирао подешавања радног простора',
  },
  'parsing.error': {
    title: 'Грешка обраде извода',
    message: 'Извод није могуће обрадити',
  },
  'parsing.error.named': {
    title: 'Грешка обраде извода',
    message: 'Извод "{{statementName}}" није могуће обрадити',
  },
  'parsing.locked': {
    title: 'Извод заштићен лозинком',
    message: 'Датотека извода је заштићена лозинком. Отпремите копију без лозинке',
  },
  'parsing.locked.named': {
    title: 'Извод заштићен лозинком',
    message: 'Датотека "{{statementName}}" је заштићена лозинком. Отпремите копију без лозинке',
  },
  'parsing.damaged': {
    title: 'Датотека извода је оштећена',
    message:
      'Датотека извода је оштећена и не може да се прочита. Поново је преузмите из своје банке',
  },
  'parsing.damaged.named': {
    title: 'Датотека извода је оштећена',
    message:
      'Датотека "{{statementName}}" је оштећена и не може да се прочита. Поново је преузмите из своје банке',
  },
  'parsing.unreadable': {
    title: 'Датотека извода не може да се прочита овде',
    message:
      'Датотека извода не може да се прочита овде. Отворите је у другом прегледачу PDF-а, нпр. у Firefox-у, одштампајте је у нови PDF и отпремите тај',
  },
  'parsing.unreadable.named': {
    title: 'Датотека извода не може да се прочита овде',
    message:
      'Датотека "{{statementName}}" не може да се прочита овде. Отворите је у другом прегледачу PDF-а, нпр. у Firefox-у, одштампајте је у нови PDF и отпремите тај',
  },
  'import.failed': {
    title: 'Увоз није успео',
    message: 'Увоз је завршио грешком',
  },
  'backup.failed': {
    title: 'Резервна копија није успела',
    message:
      'Заказана резервна копија „{{workspace}}” није успела. Отворите подешавања резервних копија да видите зашто',
  },
  'import.failed.named': {
    title: 'Увоз није успео',
    message: 'Увоз извода "{{statementName}}" није успео',
  },
  'transactions.uncategorized': {
    title: 'Трансакције без категорије',
    message: '{{count}} трансакција треба категорију',
  },
  'receipt.uncategorized': {
    title: 'Рачун без категорије',
    message: 'Нађен је рачун без категорије',
  },
  'receipt.uncategorized.named': {
    title: 'Рачун без категорије',
    message: 'Рачун "{{receiptName}}" нема категорију',
  },
  'payable.marked_paid': {
    title: 'Обавеза означена као плаћена',
    message: '{{vendor}} је означен као плаћен',
  },
  'payable.overdue': {
    title: 'Доспела обавеза',
    message: '{{vendor}}: {{amount}}, рок је био {{dueDate}}',
  },
  'payable.due_soon': {
    title: 'Обавеза доспева ускоро',
    message: '{{vendor}}: {{amount}}, рок {{dueDate}}',
  },
  'budget.exceeded': {
    title: 'Буџет је прекорачен',
    message:
      'Буџет "{{budgetName}}" прекорачио је ограничење за {{period}}: потрошено {{spent}} од {{limit}} ({{percentUsed}} %)',
  },
  'budget.exceeded.past': {
    title: 'Буџет је био прекорачен',
    message: 'Буџет "{{budgetName}}" прекорачио је ограничење за {{period}}',
  },
  'budget.warning': {
    title: 'Упозорење буџета',
    message:
      'Буџет "{{budgetName}}" достигао је {{percentUsed}} % ограничења за {{period}}: потрошено {{spent}} од {{limit}}',
  },
  'budget.exceeded.carried_in': {
    title: 'Буџет је прекорачен',
    message:
      'Буџет "{{budgetName}}" прекорачен је за {{period}}: потрошено {{spent}} од доступних {{available}}, {{percentUsed}} % (ограничење {{limit}} + {{carried}} пренето из претходних периода)',
  },
  'budget.exceeded.overspent_in': {
    title: 'Буџет је прекорачен',
    message:
      'Буџет "{{budgetName}}" прекорачен је за {{period}}: потрошено {{spent}} од доступних {{available}}, {{percentUsed}} % (ограничење {{limit}} − {{carried}} прекорачења из претходних периода)',
  },
  'budget.exceeded.nothing_left': {
    title: 'Буџет је прекорачен',
    message:
      'Буџету "{{budgetName}}" за {{period}} није остало ништа: прекорачење од {{carried}} из претходних периода пренето је и потрошило цело ограничење од {{limit}}. Потрошено: {{spent}}',
  },
  'budget.warning.carried_in': {
    title: 'Упозорење буџета',
    message:
      'Буџет "{{budgetName}}" достигао је {{percentUsed}} % доступног за {{period}}: потрошено {{spent}} од доступних {{available}} (ограничење {{limit}} + {{carried}} пренето из претходних периода)',
  },
  'budget.warning.overspent_in': {
    title: 'Упозорење буџета',
    message:
      'Буџет "{{budgetName}}" достигао је {{percentUsed}} % доступног за {{period}}: потрошено {{spent}} од доступних {{available}} (ограничење {{limit}} − {{carried}} прекорачења из претходних периода)',
  },
  'goal.behind': {
    title: '„{{goal}}“ овим темпом неће стићи на време',
    message:
      'Одвојено месечно: {{pace}}, потребно: {{required}}. Прогноза: {{forecast}}. Рок: {{dueDate}}.{{note}}',
  },
  'goal.stalled': {
    title: '„{{goal}}“ не расте',
    message:
      'У последњим пуним месецима ({{months}}) уштеђевина није порасла. Потребно месечно: {{required}}. Рок: {{dueDate}}.{{note}}',
  },
  'goal.not_feasible': {
    title: '„{{goal}}“: рок није реалан',
    message:
      'Потребно месечно: {{required}}, слободно после буџета: {{free}}. Рок: {{dueDate}}. Можете померити рок или смањити циљни износ.{{note}}',
  },
  'goal.overdue': {
    title: '„{{goal}}“: рок је прошао',
    message: 'Рок је био {{dueDate}}. Преостало за уштеду: {{remaining}}.',
  },
  'monthly.recap': {
    title: '{{month}}: ваш месец укратко',
    message:
      'Приходи {{income}}, трошкови {{spent}}, салдо {{net}}. Највише се променило: {{changes}}. Редова који још чекају у Review: {{waiting}}.',
  },
  'monthly.recap.plain': {
    title: '{{month}}: ваш месец укратко',
    message:
      'Приходи {{income}}, трошкови {{spent}}, салдо {{net}}. Редова који још чекају у Review: {{waiting}}.',
  },
  'subscription.detected': {
    title: 'Откривене претплате',
    message: 'Нађена понављајућа плаћања: {{vendors}}',
  },
  'subscription.upcoming': {
    title: 'Предстојеће наплате претплата',
    message: 'Ускоро се наплаћује: {{charges}}',
  },
  'subscription.upcoming.one': {
    title: 'Предстојећа наплата претплате',
    message: 'Ускоро се наплаћује: {{charges}}',
  },
  'tax.threshold.warning': {
    title: 'Праг за регистрацију ПДВ-а',
    message:
      'Промет је достигао {{percentUsed}} % прага за регистрацију {{threshold}} {{currency}}',
  },
  'tax.threshold.reached': {
    title: 'Праг за регистрацију је достигнут',
    message: 'Промет је достигао праг за регистрацију {{threshold}} {{currency}}',
  },
  'tax.deadline.vat': {
    title: 'Пријава ПДВ-а за {{period}} ускоро доспева',
    message: 'Пријава ПДВ-а за {{period}} ({{range}}) доспева {{dueDate}}.',
  },
  'tax.deadline.vat.overdue': {
    title: 'Пријава ПДВ-а за {{period}} је доспела',
    message: 'Доспела је {{dueDate}} и није предата.',
  },
  'tax.deadline.income': {
    title: 'Пореска пријава ускоро доспева',
    message: '{{returnName}} за {{taxYear}} доспева {{dueDate}}',
  },
  'tax.rates.official': {
    title: 'Званичне стопе ПДВ-а разликују се од ваших',
    message:
      'Званичне стопе ПДВ-а ({{country}}) разликују се од ваших. Проверите их у пореским подешавањима.',
  },
};

const sl: TranslationMap = {
  'rule.matched': {
    title: 'Uporabilo se je pravilo »{{rule}}«',
    message: '{{payee}}, {{amount}}, račun {{account}}',
  },
  'rule.matched.no_account': {
    title: 'Uporabilo se je pravilo »{{rule}}«',
    message: '{{payee}}, {{amount}}',
  },
  'rule.matched.more': {
    title: 'Uporabilo se je pravilo »{{rule}}«',
    message: 'Še novih vrstic: {{count}}',
  },
  'subscription.price_changed': {
    title: 'Cena naročnine se je spremenila',
    message:
      '{{vendor}}: {{previous}} → {{current}} {{currency}} ({{delta}} na bremenitev, {{yearly}} na leto)',
  },
  'review.waiting': {
    title: 'Postavke čakajo na pregled',
    message: '{{count}} postavk čaka v nabiralniku za pregled',
  },
  'note.mentioned': {
    title: 'Omenjeni ste bili v opombi',
    message: '{{actorName}} vas je omenil: {{excerpt}}',
  },
  'statement.uploaded': {
    title: 'Izpisek je naložen',
    message: '{{actorName}} je naložil izpisek "{{statementName}}"',
  },
  'import.committed': {
    title: 'Uvoz je končan',
    message: 'Transakcije, ki jih je uvozil {{actorName}}: {{transactionCount}}',
  },
  'category.created': {
    title: 'Kategorija je ustvarjena',
    message: '{{actorName}} je ustvaril kategorijo "{{categoryName}}"',
  },
  'category.updated': {
    title: 'Kategorija je posodobljena',
    message: '{{actorName}} je posodobil kategorijo "{{categoryName}}"',
  },
  'category.deleted': {
    title: 'Kategorija je izbrisana',
    message: '{{actorName}} je izbrisal kategorijo "{{categoryName}}"',
  },
  'member.invited': {
    title: 'Povabljen je nov član',
    message: '{{actorName}} je povabil {{invitedEmail}}',
  },
  'member.joined': {
    title: 'Član se je pridružil',
    message: '{{memberName}} se je pridružil delovnemu prostoru',
  },
  'data.deleted': {
    title: 'Podatki so izbrisani',
    message: '{{actorName}} je izbrisal {{count}} zapisov',
  },
  'workspace.updated': {
    title: 'Nastavitve delovnega prostora so posodobljene',
    message: '{{actorName}} je posodobil nastavitve delovnega prostora',
  },
  'parsing.error': {
    title: 'Napaka pri razčlenjevanju izpiska',
    message: 'Izpiska ni bilo mogoče obdelati',
  },
  'parsing.error.named': {
    title: 'Napaka pri razčlenjevanju izpiska',
    message: 'Izpiska "{{statementName}}" ni bilo mogoče obdelati',
  },
  'parsing.locked': {
    title: 'Izpisek zaščiten z geslom',
    message: 'Datoteka izpiska je zaščitena z geslom. Naložite kopijo brez gesla',
  },
  'parsing.locked.named': {
    title: 'Izpisek zaščiten z geslom',
    message: 'Datoteka "{{statementName}}" je zaščitena z geslom. Naložite kopijo brez gesla',
  },
  'parsing.damaged': {
    title: 'Datoteka izpiska je poškodovana',
    message:
      'Datoteka izpiska je poškodovana in je ni mogoče prebrati. Znova jo prenesite iz svoje banke',
  },
  'parsing.damaged.named': {
    title: 'Datoteka izpiska je poškodovana',
    message:
      'Datoteka "{{statementName}}" je poškodovana in je ni mogoče prebrati. Znova jo prenesite iz svoje banke',
  },
  'parsing.unreadable': {
    title: 'Datoteke izpiska tukaj ni mogoče prebrati',
    message:
      'Datoteke izpiska tukaj ni mogoče prebrati. Odprite jo v drugem pregledovalniku PDF, npr. v Firefoxu, natisnite jo v nov PDF in naložite tega',
  },
  'parsing.unreadable.named': {
    title: 'Datoteke izpiska tukaj ni mogoče prebrati',
    message:
      'Datoteke "{{statementName}}" tukaj ni mogoče prebrati. Odprite jo v drugem pregledovalniku PDF, npr. v Firefoxu, natisnite jo v nov PDF in naložite tega',
  },
  'import.failed': {
    title: 'Uvoz ni uspel',
    message: 'Uvoz se je končal z napako',
  },
  'backup.failed': {
    title: 'Varnostno kopiranje ni uspelo',
    message:
      'Načrtovano varnostno kopiranje »{{workspace}}« ni uspelo. Odprite nastavitve varnostnega kopiranja, da vidite zakaj',
  },
  'import.failed.named': {
    title: 'Uvoz ni uspel',
    message: 'Uvoz izpiska "{{statementName}}" ni uspel',
  },
  'transactions.uncategorized': {
    title: 'Transakcije brez kategorije',
    message: '{{count}} transakcij potrebuje kategorijo',
  },
  'receipt.uncategorized': {
    title: 'Račun brez kategorije',
    message: 'Najden je račun brez kategorije',
  },
  'receipt.uncategorized.named': {
    title: 'Račun brez kategorije',
    message: 'Račun "{{receiptName}}" nima kategorije',
  },
  'payable.marked_paid': {
    title: 'Obveznost označena kot plačana',
    message: '{{vendor}} je bil označen kot plačan',
  },
  'payable.overdue': {
    title: 'Zapadla obveznost',
    message: '{{vendor}}: {{amount}}, zapadlo {{dueDate}}',
  },
  'payable.due_soon': {
    title: 'Obveznost zapade kmalu',
    message: '{{vendor}}: {{amount}}, zapade {{dueDate}}',
  },
  'budget.exceeded': {
    title: 'Proračun je presežen',
    message:
      'Proračun "{{budgetName}}" je presegel omejitev za {{period}}: porabljeno {{spent}} od {{limit}} ({{percentUsed}} %)',
  },
  'budget.exceeded.past': {
    title: 'Proračun je bil presežen',
    message: 'Proračun "{{budgetName}}" je presegel omejitev za {{period}}',
  },
  'budget.warning': {
    title: 'Opozorilo proračuna',
    message:
      'Proračun "{{budgetName}}" je dosegel {{percentUsed}} % omejitve za {{period}}: porabljeno {{spent}} od {{limit}}',
  },
  'budget.exceeded.carried_in': {
    title: 'Proračun je presežen',
    message:
      'Proračun "{{budgetName}}" je za {{period}} presežen: porabljeno {{spent}} od razpoložljivih {{available}}, {{percentUsed}} % (omejitev {{limit}} + {{carried}} preneseno iz prejšnjih obdobij)',
  },
  'budget.exceeded.overspent_in': {
    title: 'Proračun je presežen',
    message:
      'Proračun "{{budgetName}}" je za {{period}} presežen: porabljeno {{spent}} od razpoložljivih {{available}}, {{percentUsed}} % (omejitev {{limit}} − {{carried}} prekoračitve iz prejšnjih obdobij)',
  },
  'budget.exceeded.nothing_left': {
    title: 'Proračun je presežen',
    message:
      'V proračunu "{{budgetName}}" za {{period}} ni ostalo nič: prekoračitev {{carried}} iz prejšnjih obdobij je bila prenesena in je porabila celotno omejitev {{limit}}. Porabljeno: {{spent}}',
  },
  'budget.warning.carried_in': {
    title: 'Opozorilo proračuna',
    message:
      'Proračun "{{budgetName}}" je dosegel {{percentUsed}} % razpoložljivega za {{period}}: porabljeno {{spent}} od razpoložljivih {{available}} (omejitev {{limit}} + {{carried}} preneseno iz prejšnjih obdobij)',
  },
  'budget.warning.overspent_in': {
    title: 'Opozorilo proračuna',
    message:
      'Proračun "{{budgetName}}" je dosegel {{percentUsed}} % razpoložljivega za {{period}}: porabljeno {{spent}} od razpoložljivih {{available}} (omejitev {{limit}} − {{carried}} prekoračitve iz prejšnjih obdobij)',
  },
  'goal.behind': {
    title: '»{{goal}}« v tem tempu ne bo pravočasno dosežen',
    message:
      'Odloženo na mesec: {{pace}}, potrebno: {{required}}. Napoved: {{forecast}}. Rok: {{dueDate}}.{{note}}',
  },
  'goal.stalled': {
    title: '»{{goal}}« ne raste',
    message:
      'V zadnjih polnih mesecih ({{months}}) prihranki niso zrasli. Potrebno na mesec: {{required}}. Rok: {{dueDate}}.{{note}}',
  },
  'goal.not_feasible': {
    title: '»{{goal}}«: rok ni realen',
    message:
      'Potrebno na mesec: {{required}}, prosto po proračunih: {{free}}. Rok: {{dueDate}}. Rok lahko prestavite ali znižate ciljni znesek.{{note}}',
  },
  'goal.overdue': {
    title: '»{{goal}}«: rok je potekel',
    message: 'Rok je bil {{dueDate}}. Še za privarčevati: {{remaining}}.',
  },
  'monthly.recap': {
    title: '{{month}}: vaš mesec na kratko',
    message:
      'Prihodki {{income}}, odhodki {{spent}}, saldo {{net}}. Najbolj se je spremenilo: {{changes}}. Vrstice, ki še čakajo v Review: {{waiting}}.',
  },
  'monthly.recap.plain': {
    title: '{{month}}: vaš mesec na kratko',
    message:
      'Prihodki {{income}}, odhodki {{spent}}, saldo {{net}}. Vrstice, ki še čakajo v Review: {{waiting}}.',
  },
  'subscription.detected': {
    title: 'Zaznane naročnine',
    message: 'Najdena ponavljajoča se plačila: {{vendors}}',
  },
  'subscription.upcoming': {
    title: 'Prihajajoči obračuni naročnin',
    message: 'Kmalu v obračunu: {{charges}}',
  },
  'subscription.upcoming.one': {
    title: 'Prihajajoči obračun naročnine',
    message: 'Kmalu v obračunu: {{charges}}',
  },
  'tax.threshold.warning': {
    title: 'Prag za registracijo DDV',
    message: 'Promet je dosegel {{percentUsed}} % praga za registracijo {{threshold}} {{currency}}',
  },
  'tax.threshold.reached': {
    title: 'Prag za registracijo je dosežen',
    message: 'Promet je dosegel prag za registracijo {{threshold}} {{currency}}',
  },
  'tax.deadline.vat': {
    title: 'Napoved DDV za {{period}} kmalu zapade',
    message: 'Napoved DDV za {{period}} ({{range}}) zapade {{dueDate}}.',
  },
  'tax.deadline.vat.overdue': {
    title: 'Napoved DDV za {{period}} je zapadla',
    message: 'Zapadla je {{dueDate}} in ni oddana.',
  },
  'tax.deadline.income': {
    title: 'Davčna napoved kmalu zapade',
    message: '{{returnName}} za {{taxYear}} zapade {{dueDate}}',
  },
  'tax.rates.official': {
    title: 'Uradne stopnje DDV se razlikujejo od vaših',
    message:
      'Uradne stopnje DDV ({{country}}) se razlikujejo od vaših. Preverite jih v davčnih nastavitvah.',
  },
};

const mk: TranslationMap = {
  'rule.matched': {
    title: 'Се примени правилото „{{rule}}“',
    message: '{{payee}}, {{amount}}, сметка {{account}}',
  },
  'rule.matched.no_account': {
    title: 'Се примени правилото „{{rule}}“',
    message: '{{payee}}, {{amount}}',
  },
  'rule.matched.more': {
    title: 'Се примени правилото „{{rule}}“',
    message: 'Уште нови редови: {{count}}',
  },
  'subscription.price_changed': {
    title: 'Цената на претплатата се промени',
    message:
      '{{vendor}}: {{previous}} → {{current}} {{currency}} ({{delta}} по задолжување, {{yearly}} годишно)',
  },
  'review.waiting': {
    title: 'Ставки чекаат преглед',
    message: '{{count}} ставки чекаат во сандачето за преглед',
  },
  'note.mentioned': {
    title: 'Споменати сте во белешка',
    message: '{{actorName}} ве спомна: {{excerpt}}',
  },
  'statement.uploaded': {
    title: 'Изводот е прикачен',
    message: '{{actorName}} го прикачи изводот "{{statementName}}"',
  },
  'import.committed': {
    title: 'Увозот е завршен',
    message: 'Трансакции увезени од {{actorName}}: {{transactionCount}}',
  },
  'category.created': {
    title: 'Категоријата е создадена',
    message: '{{actorName}} ја создаде категоријата "{{categoryName}}"',
  },
  'category.updated': {
    title: 'Категоријата е ажурирана',
    message: '{{actorName}} ја ажурира категоријата "{{categoryName}}"',
  },
  'category.deleted': {
    title: 'Категоријата е избришана',
    message: '{{actorName}} ја избриша категоријата "{{categoryName}}"',
  },
  'member.invited': {
    title: 'Поканет е нов член',
    message: '{{actorName}} покани {{invitedEmail}}',
  },
  'member.joined': {
    title: 'Член се придружи',
    message: '{{memberName}} се придружи на работниот простор',
  },
  'data.deleted': {
    title: 'Податоците се избришани',
    message: '{{actorName}} избриша {{count}} записи',
  },
  'workspace.updated': {
    title: 'Поставките на работниот простор се ажурирани',
    message: '{{actorName}} ги ажурира поставките на работниот простор',
  },
  'parsing.error': {
    title: 'Грешка при обработка на изводот',
    message: 'Изводот не можеше да се обработи',
  },
  'parsing.error.named': {
    title: 'Грешка при обработка на изводот',
    message: 'Изводот "{{statementName}}" не можеше да се обработи',
  },
  'parsing.locked': {
    title: 'Изводот е заштитен со лозинка',
    message: 'Датотеката на изводот е заштитена со лозинка. Прикачете копија без лозинка',
  },
  'parsing.locked.named': {
    title: 'Изводот е заштитен со лозинка',
    message: 'Датотеката "{{statementName}}" е заштитена со лозинка. Прикачете копија без лозинка',
  },
  'parsing.damaged': {
    title: 'Датотеката на изводот е оштетена',
    message:
      'Датотеката на изводот е оштетена и не може да се прочита. Преземете ја повторно од вашата банка',
  },
  'parsing.damaged.named': {
    title: 'Датотеката на изводот е оштетена',
    message:
      'Датотеката "{{statementName}}" е оштетена и не може да се прочита. Преземете ја повторно од вашата банка',
  },
  'parsing.unreadable': {
    title: 'Датотеката на изводот не може да се прочита тука',
    message:
      'Датотеката на изводот не може да се прочита тука. Отворете ја во друга програма за PDF, на пр. Firefox, испечатете ја во нов PDF и прикачете го него',
  },
  'parsing.unreadable.named': {
    title: 'Датотеката на изводот не може да се прочита тука',
    message:
      'Датотеката "{{statementName}}" не може да се прочита тука. Отворете ја во друга програма за PDF, на пр. Firefox, испечатете ја во нов PDF и прикачете го него',
  },
  'import.failed': {
    title: 'Увозот не успеа',
    message: 'Увозот заврши со грешка',
  },
  'backup.failed': {
    title: 'Резервната копија не успеа',
    message:
      'Закажаната резервна копија на „{{workspace}}“ не успеа. Отворете ги поставките за резервни копии за да видите зошто',
  },
  'import.failed.named': {
    title: 'Увозот не успеа',
    message: 'Увозот на изводот "{{statementName}}" не успеа',
  },
  'transactions.uncategorized': {
    title: 'Трансакции без категорија',
    message: '{{count}} трансакции бараат категорија',
  },
  'receipt.uncategorized': {
    title: 'Фискална сметка без категорија',
    message: 'Најдена е сметка без категорија',
  },
  'receipt.uncategorized.named': {
    title: 'Фискална сметка без категорија',
    message: 'Сметката "{{receiptName}}" нема категорија',
  },
  'payable.marked_paid': {
    title: 'Обврската е означена како платена',
    message: '{{vendor}} беше означен како платен',
  },
  'payable.overdue': {
    title: 'Пречекорена обврска',
    message: '{{vendor}}: {{amount}}, рокот беше {{dueDate}}',
  },
  'payable.due_soon': {
    title: 'Обврска со близок рок',
    message: '{{vendor}}: {{amount}}, рок {{dueDate}}',
  },
  'budget.exceeded': {
    title: 'Буџетот е пречекорен',
    message:
      'Буџетот "{{budgetName}}" го пречекори лимитот за {{period}}: потрошени {{spent}} од {{limit}} ({{percentUsed}} %)',
  },
  'budget.exceeded.past': {
    title: 'Буџетот беше пречекорен',
    message: 'Буџетот "{{budgetName}}" го пречекори лимитот за {{period}}',
  },
  'budget.warning': {
    title: 'Предупредување за буџет',
    message:
      'Буџетот "{{budgetName}}" достигна {{percentUsed}} % од лимитот за {{period}}: потрошени {{spent}} од {{limit}}',
  },
  'budget.exceeded.carried_in': {
    title: 'Буџетот е пречекорен',
    message:
      'Буџетот "{{budgetName}}" е пречекорен за {{period}}: потрошени {{spent}} од достапни {{available}}, {{percentUsed}} % (лимит {{limit}} + {{carried}} пренесени од претходни периоди)',
  },
  'budget.exceeded.overspent_in': {
    title: 'Буџетот е пречекорен',
    message:
      'Буџетот "{{budgetName}}" е пречекорен за {{period}}: потрошени {{spent}} од достапни {{available}}, {{percentUsed}} % (лимит {{limit}} − {{carried}} пречекорување од претходни периоди)',
  },
  'budget.exceeded.nothing_left': {
    title: 'Буџетот е пречекорен',
    message:
      'Во буџетот "{{budgetName}}" не остана ништо за {{period}}: пречекорувањето од {{carried}} од претходни периоди беше пренесено и го потроши целиот лимит од {{limit}}. Потрошени: {{spent}}',
  },
  'budget.warning.carried_in': {
    title: 'Предупредување за буџет',
    message:
      'Буџетот "{{budgetName}}" достигна {{percentUsed}} % од достапното за {{period}}: потрошени {{spent}} од достапни {{available}} (лимит {{limit}} + {{carried}} пренесени од претходни периоди)',
  },
  'budget.warning.overspent_in': {
    title: 'Предупредување за буџет',
    message:
      'Буџетот "{{budgetName}}" достигна {{percentUsed}} % од достапното за {{period}}: потрошени {{spent}} од достапни {{available}} (лимит {{limit}} − {{carried}} пречекорување од претходни периоди)',
  },
  'goal.behind': {
    title: '„{{goal}}“ со ова темпо нема да стигне навреме',
    message:
      'Одвоено месечно: {{pace}}, потребно: {{required}}. Прогноза: {{forecast}}. Рок: {{dueDate}}.{{note}}',
  },
  'goal.stalled': {
    title: '„{{goal}}“ не расте',
    message:
      'Во последните полни месеци ({{months}}) заштедата не порасна. Потребно месечно: {{required}}. Рок: {{dueDate}}.{{note}}',
  },
  'goal.not_feasible': {
    title: '„{{goal}}“: рокот не е реален',
    message:
      'Потребно месечно: {{required}}, слободно по буџетите: {{free}}. Рок: {{dueDate}}. Можете да го поместите рокот или да го намалите износот на целта.{{note}}',
  },
  'goal.overdue': {
    title: '„{{goal}}“: рокот помина',
    message: 'Рокот беше {{dueDate}}. Останува да се заштеди: {{remaining}}.',
  },
  'monthly.recap': {
    title: '{{month}}: вашиот месец накратко',
    message:
      'Приходи {{income}}, трошоци {{spent}}, салдо {{net}}. Најмногу се смени: {{changes}}. Редови што сè уште чекаат во Review: {{waiting}}.',
  },
  'monthly.recap.plain': {
    title: '{{month}}: вашиот месец накратко',
    message:
      'Приходи {{income}}, трошоци {{spent}}, салдо {{net}}. Редови што сè уште чекаат во Review: {{waiting}}.',
  },
  'subscription.detected': {
    title: 'Откриени претплати',
    message: 'Најдени повторливи плаќања: {{vendors}}',
  },
  'subscription.upcoming': {
    title: 'Претстојни наплати за претплати',
    message: 'Наскоро се наплатува: {{charges}}',
  },
  'subscription.upcoming.one': {
    title: 'Претстојна наплата за претплата',
    message: 'Наскоро се наплатува: {{charges}}',
  },
  'tax.threshold.warning': {
    title: 'Праг за регистрација за ДДВ',
    message:
      'Прометот достигна {{percentUsed}} % од прагот за регистрација {{threshold}} {{currency}}',
  },
  'tax.threshold.reached': {
    title: 'Прагот за регистрација е достигнат',
    message: 'Прометот достигна прагот за регистрација {{threshold}} {{currency}}',
  },
  'tax.deadline.vat': {
    title: 'Пријавата за ДДВ за {{period}} наскоро доспева',
    message: 'Пријавата за ДДВ за {{period}} ({{range}}) доспева на {{dueDate}}.',
  },
  'tax.deadline.vat.overdue': {
    title: 'Пријавата за ДДВ за {{period}} е пречекорена',
    message: 'Доспеа на {{dueDate}} и не е поднесена.',
  },
  'tax.deadline.income': {
    title: 'Даночната пријава за доход наскоро доспева',
    message: '{{returnName}} за {{taxYear}} доспева на {{dueDate}}',
  },
  'tax.rates.official': {
    title: 'Официјалните стапки на ДДВ се разликуваат од вашите',
    message:
      'Официјалните стапки на ДДВ ({{country}}) се разликуваат од вашите. Проверете ги во даночните поставки.',
  },
};

const be: TranslationMap = {
  'rule.matched': {
    title: 'Спрацавала правіла «{{rule}}»',
    message: '{{payee}}, {{amount}}, рахунак {{account}}',
  },
  'rule.matched.no_account': {
    title: 'Спрацавала правіла «{{rule}}»',
    message: '{{payee}}, {{amount}}',
  },
  'rule.matched.more': {
    title: 'Спрацавала правіла «{{rule}}»',
    message: 'Яшчэ новых радкоў: {{count}}',
  },
  'subscription.price_changed': {
    title: 'Кошт падпіскі змяніўся',
    message:
      '{{vendor}}: {{previous}} → {{current}} {{currency}} ({{delta}} за спісанне, {{yearly}} у год)',
  },
  'review.waiting': {
    title: 'Запісы чакаюць праверкі',
    message: '{{count}} запісаў чакаюць у скрыні праверкі',
  },
  'note.mentioned': {
    title: 'Вас згадалі ў заўвазе',
    message: '{{actorName}} згадаў вас: {{excerpt}}',
  },
  'statement.uploaded': {
    title: 'Выпіска загружана',
    message: '{{actorName}} загрузіў выпіску «{{statementName}}»',
  },
  'import.committed': {
    title: 'Імпарт завершаны',
    message: '{{actorName}} імпартаваў транзакцый: {{transactionCount}}',
  },
  'category.created': {
    title: 'Катэгорыя створана',
    message: '{{actorName}} стварыў катэгорыю «{{categoryName}}»',
  },
  'category.updated': {
    title: 'Катэгорыя абноўлена',
    message: '{{actorName}} абнавіў катэгорыю «{{categoryName}}»',
  },
  'category.deleted': {
    title: 'Катэгорыя выдалена',
    message: '{{actorName}} выдаліў катэгорыю «{{categoryName}}»',
  },
  'member.invited': {
    title: 'Запрошаны новы ўдзельнік',
    message: '{{actorName}} запрасіў {{invitedEmail}}',
  },
  'member.joined': {
    title: 'Удзельнік далучыўся',
    message: '{{memberName}} далучыўся да працоўнай прасторы',
  },
  'data.deleted': {
    title: 'Даныя выдалены',
    message: '{{actorName}} выдаліў {{count}} запісаў',
  },
  'workspace.updated': {
    title: 'Налады працоўнай прасторы абноўлены',
    message: '{{actorName}} абнавіў налады працоўнай прасторы',
  },
  'parsing.error': {
    title: 'Памылка разбору выпіскі',
    message: 'Не ўдалося апрацаваць выпіску',
  },
  'parsing.error.named': {
    title: 'Памылка разбору выпіскі',
    message: 'Не ўдалося апрацаваць выпіску «{{statementName}}»',
  },
  'parsing.locked': {
    title: 'Выпіска абаронена паролем',
    message: 'Файл выпіскі абаронены паролем. Загрузіце копію без пароля',
  },
  'parsing.locked.named': {
    title: 'Выпіска абаронена паролем',
    message: 'Файл «{{statementName}}» абаронены паролем. Загрузіце копію без пароля',
  },
  'parsing.damaged': {
    title: 'Файл выпіскі пашкоджаны',
    message: 'Файл выпіскі пашкоджаны, яго нельга прачытаць. Спампуйце яго зноў у банку',
  },
  'parsing.damaged.named': {
    title: 'Файл выпіскі пашкоджаны',
    message:
      'Файл «{{statementName}}» пашкоджаны, яго нельга прачытаць. Спампуйце яго зноў у банку',
  },
  'parsing.unreadable': {
    title: 'Файл выпіскі тут не чытаецца',
    message:
      'Файл выпіскі не ўдаецца прачытаць тут. Адкрыйце яго у іншай праграме для PDF, напрыклад у Firefox, раздрукуйце ў новы PDF і загрузіце яго',
  },
  'parsing.unreadable.named': {
    title: 'Файл выпіскі тут не чытаецца',
    message:
      'Файл «{{statementName}}» не ўдаецца прачытаць тут. Адкрыйце яго у іншай праграме для PDF, напрыклад у Firefox, раздрукуйце ў новы PDF і загрузіце яго',
  },
  'import.failed': {
    title: 'Імпарт не ўдаўся',
    message: 'Імпарт завяршыўся памылкай',
  },
  'backup.failed': {
    title: 'Рэзервовая копія не створана',
    message:
      'Планавая рэзервовая копія «{{workspace}}» не стварылася. Адкрыйце налады рэзервовага капіявання, каб даведацца прычыну',
  },
  'import.failed.named': {
    title: 'Імпарт не ўдаўся',
    message: 'Імпарт выпіскі «{{statementName}}» не ўдаўся',
  },
  'transactions.uncategorized': {
    title: 'Транзакцыі без катэгорыі',
    message: '{{count}} транзакцый патрабуюць катэгорыю',
  },
  'receipt.uncategorized': {
    title: 'Чэк без катэгорыі',
    message: 'Знойдзены чэк без катэгорыі',
  },
  'receipt.uncategorized.named': {
    title: 'Чэк без катэгорыі',
    message: 'У чэка «{{receiptName}}» няма катэгорыі',
  },
  'payable.marked_paid': {
    title: 'Плацёж пазначаны як аплачаны',
    message: '{{vendor}} пазначаны як аплачаны',
  },
  'payable.overdue': {
    title: 'Пратэрмінаваны плацёж',
    message: '{{vendor}}: {{amount}}, тэрмін аплаты быў {{dueDate}}',
  },
  'payable.due_soon': {
    title: 'Плацёж хутка настане',
    message: '{{vendor}}: {{amount}}, тэрмін аплаты {{dueDate}}',
  },
  'budget.exceeded': {
    title: 'Бюджэт перавышаны',
    message:
      'Бюджэт «{{budgetName}}» перавысіў ліміт за {{period}}: выдаткавана {{spent}} з {{limit}} ({{percentUsed}} %)',
  },
  'budget.exceeded.past': {
    title: 'Бюджэт быў перавышаны',
    message: 'Бюджэт «{{budgetName}}» перавысіў ліміт за {{period}}',
  },
  'budget.warning': {
    title: 'Папярэджанне па бюджэце',
    message:
      'Бюджэт «{{budgetName}}» дасягнуў {{percentUsed}} % ліміту за {{period}}: выдаткавана {{spent}} з {{limit}}',
  },
  'budget.exceeded.carried_in': {
    title: 'Бюджэт перавышаны',
    message:
      'Бюджэт «{{budgetName}}» перавышаны за {{period}}: выдаткавана {{spent}} з даступных {{available}}, {{percentUsed}} % (ліміт {{limit}} + {{carried}} перанесена з мінулых перыядаў)',
  },
  'budget.exceeded.overspent_in': {
    title: 'Бюджэт перавышаны',
    message:
      'Бюджэт «{{budgetName}}» перавышаны за {{period}}: выдаткавана {{spent}} з даступных {{available}}, {{percentUsed}} % (ліміт {{limit}} − {{carried}} перавыдатку мінулых перыядаў)',
  },
  'budget.exceeded.nothing_left': {
    title: 'Бюджэт перавышаны',
    message:
      "У бюджэце «{{budgetName}}» на {{period}} нічога не засталося: перавыдатак мінулых перыядаў {{carried}} перанесены і з'еў увесь ліміт {{limit}}. Выдаткавана: {{spent}}",
  },
  'budget.warning.carried_in': {
    title: 'Папярэджанне па бюджэце',
    message:
      'Бюджэт «{{budgetName}}» дасягнуў {{percentUsed}} % даступнага за {{period}}: выдаткавана {{spent}} з даступных {{available}} (ліміт {{limit}} + {{carried}} перанесена з мінулых перыядаў)',
  },
  'budget.warning.overspent_in': {
    title: 'Папярэджанне па бюджэце',
    message:
      'Бюджэт «{{budgetName}}» дасягнуў {{percentUsed}} % даступнага за {{period}}: выдаткавана {{spent}} з даступных {{available}} (ліміт {{limit}} − {{carried}} перавыдатку мінулых перыядаў)',
  },
  'goal.behind': {
    title: '«{{goal}}»: у такім тэмпе да тэрміну не паспець',
    message:
      'Адкладаецца на месяц: {{pace}}, патрэбна: {{required}}. Прагноз: {{forecast}}. Тэрмін: {{dueDate}}.{{note}}',
  },
  'goal.stalled': {
    title: '«{{goal}}» не расце',
    message:
      'За апошнія поўныя месяцы ({{months}}) зберажэнні не выраслі. Патрэбна на месяц: {{required}}. Тэрмін: {{dueDate}}.{{note}}',
  },
  'goal.not_feasible': {
    title: '«{{goal}}»: тэрмін нерэалістычны',
    message:
      'Патрэбна на месяц: {{required}}, вольна пасля бюджэтаў: {{free}}. Тэрмін: {{dueDate}}. Можна перанесці тэрмін або паменшыць суму мэты.{{note}}',
  },
  'goal.overdue': {
    title: '«{{goal}}»: тэрмін мінуў',
    message: 'Тэрмін быў {{dueDate}}. Засталося назапасіць: {{remaining}}.',
  },
  'monthly.recap': {
    title: '{{month}}: ваш месяц каротка',
    message:
      'Даходы {{income}}, расходы {{spent}}, вынік {{net}}. Больш за ўсё змяніліся: {{changes}}. Радкоў чакае ў Review: {{waiting}}.',
  },
  'monthly.recap.plain': {
    title: '{{month}}: ваш месяц каротка',
    message:
      'Даходы {{income}}, расходы {{spent}}, вынік {{net}}. Радкоў чакае ў Review: {{waiting}}.',
  },
  'subscription.detected': {
    title: 'Выяўлены падпіскі',
    message: 'Знойдзены паўтаральныя плацяжы: {{vendors}}',
  },
  'subscription.upcoming': {
    title: 'Хуткія спісанні па падпісках',
    message: 'Хутка спішуцца: {{charges}}',
  },
  'subscription.upcoming.one': {
    title: 'Хуткае спісанне па падпісцы',
    message: 'Хутка спішацца: {{charges}}',
  },
  'tax.threshold.warning': {
    title: 'Парог рэгістрацыі ПДВ',
    message: 'Абарот дасягнуў {{percentUsed}} % парога рэгістрацыі {{threshold}} {{currency}}',
  },
  'tax.threshold.reached': {
    title: 'Парог рэгістрацыі дасягнуты',
    message: 'Абарот дасягнуў парога рэгістрацыі {{threshold}} {{currency}}',
  },
  'tax.deadline.vat': {
    title: 'Хутка тэрмін дэкларацыі па ПДВ за {{period}}',
    message: 'Дэкларацыю па ПДВ за {{period}} ({{range}}) трэба падаць да {{dueDate}}.',
  },
  'tax.deadline.vat.overdue': {
    title: 'Пратэрмінавана дэкларацыя па ПДВ за {{period}}',
    message: 'Тэрмін быў {{dueDate}}, дэкларацыя не пададзена.',
  },
  'tax.deadline.income': {
    title: 'Дэкларацыя аб падатку на даходы хутка настане',
    message: '{{returnName}} за {{taxYear}} трэба падаць да {{dueDate}}',
  },
  'tax.rates.official': {
    title: 'Афіцыйныя стаўкі ПДВ адрозніваюцца ад вашых',
    message:
      'Афіцыйныя стаўкі ПДВ ({{country}}) адрозніваюцца ад вашых. Праверце іх у падатковых наладах.',
  },
};

const bs: TranslationMap = {
  'rule.matched': {
    title: 'Primijenjeno je pravilo „{{rule}}”',
    message: '{{payee}}, {{amount}}, račun {{account}}',
  },
  'rule.matched.no_account': {
    title: 'Primijenjeno je pravilo „{{rule}}”',
    message: '{{payee}}, {{amount}}',
  },
  'rule.matched.more': {
    title: 'Primijenjeno je pravilo „{{rule}}”',
    message: 'Još novih redova: {{count}}',
  },
  'subscription.price_changed': {
    title: 'Cijena pretplate se promijenila',
    message:
      '{{vendor}}: {{previous}} → {{current}} {{currency}} ({{delta}} po terećenju, {{yearly}} godišnje)',
  },
  'review.waiting': {
    title: 'Stavke čekaju pregled',
    message: '{{count}} stavki čeka u sandučetu za pregled',
  },
  'note.mentioned': {
    title: 'Spomenuti ste u bilješci',
    message: '{{actorName}} vas je spomenuo: {{excerpt}}',
  },
  'statement.uploaded': {
    title: 'Izvod je prenesen',
    message: '{{actorName}} je prenio izvod "{{statementName}}"',
  },
  'import.committed': {
    title: 'Uvoz je završen',
    message: 'Transakcije koje je uvezao {{actorName}}: {{transactionCount}}',
  },
  'category.created': {
    title: 'Kategorija je napravljena',
    message: '{{actorName}} je napravio kategoriju "{{categoryName}}"',
  },
  'category.updated': {
    title: 'Kategorija je ažurirana',
    message: '{{actorName}} je ažurirao kategoriju "{{categoryName}}"',
  },
  'category.deleted': {
    title: 'Kategorija je izbrisana',
    message: '{{actorName}} je izbrisao kategoriju "{{categoryName}}"',
  },
  'member.invited': {
    title: 'Pozvan je novi član',
    message: '{{actorName}} je pozvao {{invitedEmail}}',
  },
  'member.joined': {
    title: 'Član se pridružio',
    message: '{{memberName}} se pridružio radnom prostoru',
  },
  'data.deleted': {
    title: 'Podaci su izbrisani',
    message: '{{actorName}} je izbrisao {{count}} zapisa',
  },
  'workspace.updated': {
    title: 'Postavke radnog prostora su ažurirane',
    message: '{{actorName}} je ažurirao postavke radnog prostora',
  },
  'parsing.error': {
    title: 'Greška obrade izvoda',
    message: 'Izvod nije moguće obraditi',
  },
  'parsing.error.named': {
    title: 'Greška obrade izvoda',
    message: 'Izvod "{{statementName}}" nije moguće obraditi',
  },
  'parsing.locked': {
    title: 'Izvod zaštićen lozinkom',
    message: 'Datoteka izvoda je zaštićena lozinkom. Učitajte kopiju bez lozinke',
  },
  'parsing.locked.named': {
    title: 'Izvod zaštićen lozinkom',
    message: 'Datoteka "{{statementName}}" je zaštićena lozinkom. Učitajte kopiju bez lozinke',
  },
  'parsing.damaged': {
    title: 'Datoteka izvoda je oštećena',
    message:
      'Datoteka izvoda je oštećena i ne može se pročitati. Ponovo je preuzmite iz svoje banke',
  },
  'parsing.damaged.named': {
    title: 'Datoteka izvoda je oštećena',
    message:
      'Datoteka "{{statementName}}" je oštećena i ne može se pročitati. Ponovo je preuzmite iz svoje banke',
  },
  'parsing.unreadable': {
    title: 'Datoteka izvoda ne može se ovdje pročitati',
    message:
      'Datoteka izvoda ne može se ovdje pročitati. Otvorite je u drugom pregledniku PDF-a, npr. u Firefoxu, odštampajte je u novi PDF i učitajte taj',
  },
  'parsing.unreadable.named': {
    title: 'Datoteka izvoda ne može se ovdje pročitati',
    message:
      'Datoteka "{{statementName}}" ne može se ovdje pročitati. Otvorite je u drugom pregledniku PDF-a, npr. u Firefoxu, odštampajte je u novi PDF i učitajte taj',
  },
  'import.failed': {
    title: 'Uvoz nije uspio',
    message: 'Uvoz je završio greškom',
  },
  'backup.failed': {
    title: 'Sigurnosna kopija nije uspjela',
    message:
      'Zakazana sigurnosna kopija „{{workspace}}” nije uspjela. Otvorite postavke sigurnosnog kopiranja da vidite zašto',
  },
  'import.failed.named': {
    title: 'Uvoz nije uspio',
    message: 'Uvoz izvoda "{{statementName}}" nije uspio',
  },
  'transactions.uncategorized': {
    title: 'Transakcije bez kategorije',
    message: '{{count}} transakcija treba kategoriju',
  },
  'receipt.uncategorized': {
    title: 'Račun bez kategorije',
    message: 'Nađen je račun bez kategorije',
  },
  'receipt.uncategorized.named': {
    title: 'Račun bez kategorije',
    message: 'Račun "{{receiptName}}" nema kategoriju',
  },
  'payable.marked_paid': {
    title: 'Obaveza označena kao plaćena',
    message: '{{vendor}} je označen kao plaćen',
  },
  'payable.overdue': {
    title: 'Dospjela obaveza',
    message: '{{vendor}}: {{amount}}, rok je bio {{dueDate}}',
  },
  'payable.due_soon': {
    title: 'Obaveza dospijeva uskoro',
    message: '{{vendor}}: {{amount}}, rok {{dueDate}}',
  },
  'budget.exceeded': {
    title: 'Budžet je prekoračen',
    message:
      'Budžet "{{budgetName}}" prekoračio je ograničenje za {{period}}: potrošeno {{spent}} od {{limit}} ({{percentUsed}} %)',
  },
  'budget.exceeded.past': {
    title: 'Budžet je bio prekoračen',
    message: 'Budžet "{{budgetName}}" prekoračio je ograničenje za {{period}}',
  },
  'budget.warning': {
    title: 'Upozorenje budžeta',
    message:
      'Budžet "{{budgetName}}" dosegao je {{percentUsed}} % ograničenja za {{period}}: potrošeno {{spent}} od {{limit}}',
  },
  'budget.exceeded.carried_in': {
    title: 'Budžet je prekoračen',
    message:
      'Budžet "{{budgetName}}" prekoračen je za {{period}}: potrošeno {{spent}} od dostupnih {{available}}, {{percentUsed}} % (ograničenje {{limit}} + {{carried}} preneseno iz prethodnih perioda)',
  },
  'budget.exceeded.overspent_in': {
    title: 'Budžet je prekoračen',
    message:
      'Budžet "{{budgetName}}" prekoračen je za {{period}}: potrošeno {{spent}} od dostupnih {{available}}, {{percentUsed}} % (ograničenje {{limit}} − {{carried}} prekoračenja iz prethodnih perioda)',
  },
  'budget.exceeded.nothing_left': {
    title: 'Budžet je prekoračen',
    message:
      'Budžetu "{{budgetName}}" za {{period}} nije ostalo ništa: prekoračenje od {{carried}} iz prethodnih perioda preneseno je i potrošilo cijelo ograničenje od {{limit}}. Potrošeno: {{spent}}',
  },
  'budget.warning.carried_in': {
    title: 'Upozorenje budžeta',
    message:
      'Budžet "{{budgetName}}" dosegao je {{percentUsed}} % dostupnog za {{period}}: potrošeno {{spent}} od dostupnih {{available}} (ograničenje {{limit}} + {{carried}} preneseno iz prethodnih perioda)',
  },
  'budget.warning.overspent_in': {
    title: 'Upozorenje budžeta',
    message:
      'Budžet "{{budgetName}}" dosegao je {{percentUsed}} % dostupnog za {{period}}: potrošeno {{spent}} od dostupnih {{available}} (ograničenje {{limit}} − {{carried}} prekoračenja iz prethodnih perioda)',
  },
  'goal.behind': {
    title: '„{{goal}}“ ovim tempom neće stići na vrijeme',
    message:
      'Odvojeno mjesečno: {{pace}}, potrebno: {{required}}. Prognoza: {{forecast}}. Rok: {{dueDate}}.{{note}}',
  },
  'goal.stalled': {
    title: '„{{goal}}“ ne raste',
    message:
      'U posljednjim punim mjesecima ({{months}}) ušteđevina nije porasla. Potrebno mjesečno: {{required}}. Rok: {{dueDate}}.{{note}}',
  },
  'goal.not_feasible': {
    title: '„{{goal}}“: rok nije realan',
    message:
      'Potrebno mjesečno: {{required}}, slobodno nakon budžeta: {{free}}. Rok: {{dueDate}}. Možete pomjeriti rok ili smanjiti ciljni iznos.{{note}}',
  },
  'goal.overdue': {
    title: '„{{goal}}“: rok je prošao',
    message: 'Rok je bio {{dueDate}}. Preostalo za uštedjeti: {{remaining}}.',
  },
  'monthly.recap': {
    title: '{{month}}: vaš mjesec ukratko',
    message:
      'Prihodi {{income}}, troškovi {{spent}}, saldo {{net}}. Najviše se promijenilo: {{changes}}. Redova koji još čekaju u Review: {{waiting}}.',
  },
  'monthly.recap.plain': {
    title: '{{month}}: vaš mjesec ukratko',
    message:
      'Prihodi {{income}}, troškovi {{spent}}, saldo {{net}}. Redova koji još čekaju u Review: {{waiting}}.',
  },
  'subscription.detected': {
    title: 'Otkrivene pretplate',
    message: 'Nađena ponavljajuća plaćanja: {{vendors}}',
  },
  'subscription.upcoming': {
    title: 'Predstojeće naplate pretplata',
    message: 'Uskoro se naplaćuje: {{charges}}',
  },
  'subscription.upcoming.one': {
    title: 'Predstojeća naplata pretplate',
    message: 'Uskoro se naplaćuje: {{charges}}',
  },
  'tax.threshold.warning': {
    title: 'Prag za registraciju PDV-a',
    message: 'Promet je dosegao {{percentUsed}} % praga za registraciju {{threshold}} {{currency}}',
  },
  'tax.threshold.reached': {
    title: 'Prag za registraciju je dosegnut',
    message: 'Promet je dosegao prag za registraciju {{threshold}} {{currency}}',
  },
  'tax.deadline.vat': {
    title: 'Prijava PDV-a za {{period}} uskoro dospijeva',
    message: 'Prijava PDV-a za {{period}} ({{range}}) dospijeva {{dueDate}}.',
  },
  'tax.deadline.vat.overdue': {
    title: 'Prijava PDV-a za {{period}} je dospjela',
    message: 'Dospjela je {{dueDate}} i nije predana.',
  },
  'tax.deadline.income': {
    title: 'Porezna prijava uskoro dospijeva',
    message: '{{returnName}} za {{taxYear}} dospijeva {{dueDate}}',
  },
  'tax.rates.official': {
    title: 'Službene stope PDV-a razlikuju se od vaših',
    message:
      'Službene stope PDV-a ({{country}}) razlikuju se od vaših. Provjerite ih u poreznim postavkama.',
  },
};

const hsb: TranslationMap = {
  'rule.matched': {
    title: 'Prawidło „{{rule}}“ je so nałožiło',
    message: '{{payee}}, {{amount}}, konto {{account}}',
  },
  'rule.matched.no_account': {
    title: 'Prawidło „{{rule}}“ je so nałožiło',
    message: '{{payee}}, {{amount}}',
  },
  'rule.matched.more': {
    title: 'Prawidło „{{rule}}“ je so nałožiło',
    message: 'Dalše nowe linki: {{count}}',
  },
  'subscription.price_changed': {
    title: 'Płaćizna abonementa je so změniła',
    message:
      '{{vendor}}: {{previous}} → {{current}} {{currency}} ({{delta}} na wotknihowanje, {{yearly}} wob lěto)',
  },
  'review.waiting': {
    title: 'Zapiski čakaja na přepruwowanje',
    message: '{{count}} zapiskow čaka w kašćiku za přepruwowanje',
  },
  'note.mentioned': {
    title: 'Sće so w notici naspomnjeli',
    message: '{{actorName}} je was naspomnił: {{excerpt}}',
  },
  'statement.uploaded': {
    title: 'Wupis je nahrate',
    message: '{{actorName}} je wupis "{{statementName}}" nahrał',
  },
  'import.committed': {
    title: 'Import je dokónčeny',
    message: 'Transakcije, kotrež je {{actorName}} importował: {{transactionCount}}',
  },
  'category.created': {
    title: 'Kategorija je załožena',
    message: '{{actorName}} je kategoriju "{{categoryName}}" załožił',
  },
  'category.updated': {
    title: 'Kategorija je aktualizowana',
    message: '{{actorName}} je kategoriju "{{categoryName}}" aktualizował',
  },
  'category.deleted': {
    title: 'Kategorija je zhašana',
    message: '{{actorName}} je kategoriju "{{categoryName}}" zhašał',
  },
  'member.invited': {
    title: 'Nowy čłon je přeprošeny',
    message: '{{actorName}} je {{invitedEmail}} přeprosył',
  },
  'member.joined': {
    title: 'Čłon je so přizamknył',
    message: '{{memberName}} je so dźěłowemu rumej přizamknył',
  },
  'data.deleted': {
    title: 'Daty su zhašane',
    message: '{{actorName}} je {{count}} zapiskow zhašał',
  },
  'workspace.updated': {
    title: 'Nastajenja dźěłoweho ruma su aktualizowane',
    message: '{{actorName}} je nastajenja dźěłoweho ruma aktualizował',
  },
  'parsing.error': {
    title: 'Zmylk při analyzy wupisa',
    message: 'Wupis njeda so předźěłać',
  },
  'parsing.error.named': {
    title: 'Zmylk při analyzy wupisa',
    message: 'Wupis "{{statementName}}" njeda so předźěłać',
  },
  'parsing.locked': {
    title: 'Wupis je z hesłom škitany',
    message: 'Dataja wupisa je z hesłom škitana. Nahrajće kopiju bjez hesła',
  },
  'parsing.locked.named': {
    title: 'Wupis je z hesłom škitany',
    message: 'Dataja "{{statementName}}" je z hesłom škitana. Nahrajće kopiju bjez hesła',
  },
  'parsing.damaged': {
    title: 'Dataja wupisa je wobškodźena',
    message: 'Dataja wupisa je wobškodźena a njeda so čitać. Sćehńće ju znowa wot swojeje banki',
  },
  'parsing.damaged.named': {
    title: 'Dataja wupisa je wobškodźena',
    message:
      'Dataja "{{statementName}}" je wobškodźena a njeda so čitać. Sćehńće ju znowa wot swojeje banki',
  },
  'parsing.unreadable': {
    title: 'Dataja wupisa njeda so tu čitać',
    message:
      'Dataja wupisa njeda so tu čitać. Wočińće ju w druhim programje za PDF, na př. we Firefoxu, ćišćće ju do noweho PDF a nahrajće tón',
  },
  'parsing.unreadable.named': {
    title: 'Dataja wupisa njeda so tu čitać',
    message:
      'Dataja "{{statementName}}" njeda so tu čitać. Wočińće ju w druhim programje za PDF, na př. we Firefoxu, ćišćće ju do noweho PDF a nahrajće tón',
  },
  'import.failed': {
    title: 'Import je so njeporadźił',
    message: 'Import je so ze zmylkom skónčił',
  },
  'backup.failed': {
    title: 'Zawěsćenje njeje so poradźiło',
    message:
      'Planowane zawěsćenje „{{workspace}}“ njeje so poradźiło. Wočińće nastajenja zawěsćenja, zo byšće přičinu widźał',
  },
  'import.failed.named': {
    title: 'Import je so njeporadźił',
    message: 'Import wupisa "{{statementName}}" je so njeporadźił',
  },
  'transactions.uncategorized': {
    title: 'Transakcije bjez kategorije',
    message: '{{count}} transakcijow trjeba kategoriju',
  },
  'receipt.uncategorized': {
    title: 'Kwitancija bjez kategorije',
    message: 'Kwitancija bjez kategorije je namakana',
  },
  'receipt.uncategorized.named': {
    title: 'Kwitancija bjez kategorije',
    message: 'Kwitancija "{{receiptName}}" nima kategoriju',
  },
  'payable.marked_paid': {
    title: 'Dołh je jako zapłaćeny markowany',
    message: '{{vendor}} bu jako zapłaćeny markowany',
  },
  'payable.overdue': {
    title: 'Přepadnjeny dołh',
    message: '{{vendor}}: {{amount}}, termin bě {{dueDate}}',
  },
  'payable.due_soon': {
    title: 'Dołh bórze dospěje',
    message: '{{vendor}}: {{amount}}, termin {{dueDate}}',
  },
  'budget.exceeded': {
    title: 'Budget je překročeny',
    message:
      'Budget "{{budgetName}}" je swój limit za {{period}} překročił: {{spent}} z {{limit}} wudate ({{percentUsed}} %)',
  },
  'budget.exceeded.past': {
    title: 'Budget bu překročeny',
    message: 'Budget "{{budgetName}}" je limit za {{period}} překročił',
  },
  'budget.warning': {
    title: 'Warnowanje budgeta',
    message:
      'Budget "{{budgetName}}" je {{percentUsed}} % swojeho limita za {{period}} docpěł: {{spent}} z {{limit}} wudate',
  },
  'budget.exceeded.carried_in': {
    title: 'Budget je překročeny',
    message:
      'Budget "{{budgetName}}" je za {{period}} překročeny: {{spent}} z {{available}} k dispoziciji wudate, {{percentUsed}} % (limit {{limit}} + {{carried}} z předchadnych dobow přenjesene)',
  },
  'budget.exceeded.overspent_in': {
    title: 'Budget je překročeny',
    message:
      'Budget "{{budgetName}}" je za {{period}} překročeny: {{spent}} z {{available}} k dispoziciji wudate, {{percentUsed}} % (limit {{limit}} − {{carried}} překročenja z předchadnych dobow)',
  },
  'budget.exceeded.nothing_left': {
    title: 'Budget je překročeny',
    message:
      'Budget "{{budgetName}}" njeměješe za {{period}} ničo wjace: překročenje {{carried}} z předchadnych dobow bu přenjesene a je cyły limit {{limit}} trjebało. Wudate: {{spent}}',
  },
  'budget.warning.carried_in': {
    title: 'Warnowanje budgeta',
    message:
      'Budget "{{budgetName}}" je {{percentUsed}} % toho, štož je za {{period}} k dispoziciji, docpěł: {{spent}} z {{available}} k dispoziciji wudate (limit {{limit}} + {{carried}} z předchadnych dobow přenjesene)',
  },
  'budget.warning.overspent_in': {
    title: 'Warnowanje budgeta',
    message:
      'Budget "{{budgetName}}" je {{percentUsed}} % toho, štož je za {{period}} k dispoziciji, docpěł: {{spent}} z {{available}} k dispoziciji wudate (limit {{limit}} − {{carried}} překročenja z předchadnych dobow)',
  },
  'goal.behind': {
    title: '„{{goal}}“ w tutym tempje termin njedocpěje',
    message:
      'Měsačnje wotpołožene: {{pace}}, trěbne: {{required}}. Prognoza: {{forecast}}. Termin: {{dueDate}}.{{note}}',
  },
  'goal.stalled': {
    title: '„{{goal}}“ njerosće',
    message:
      'W poslednich połnych měsacach ({{months}}) zalutowane pjenjezy njejsu přirostli. Měsačnje trěbne: {{required}}. Termin: {{dueDate}}.{{note}}',
  },
  'goal.not_feasible': {
    title: '„{{goal}}“: termin njeje realistiski',
    message:
      'Měsačnje trěbne: {{required}}, swobodne po budgetach: {{free}}. Termin: {{dueDate}}. Móžeće termin přestorčić abo cilowu sumu pomjeńšić.{{note}}',
  },
  'goal.overdue': {
    title: '„{{goal}}“: termin je nimo',
    message: 'Termin bě {{dueDate}}. Hišće zalutować: {{remaining}}.',
  },
  'monthly.recap': {
    title: '{{month}}: twój měsac krótko',
    message:
      'Dochody {{income}}, wudawki {{spent}}, saldo {{net}}. Najbóle změnjene: {{changes}}. Linki, kotrež hišće w Review čakaja: {{waiting}}.',
  },
  'monthly.recap.plain': {
    title: '{{month}}: twój měsac krótko',
    message:
      'Dochody {{income}}, wudawki {{spent}}, saldo {{net}}. Linki, kotrež hišće w Review čakaja: {{waiting}}.',
  },
  'subscription.detected': {
    title: 'Spóznate abonementy',
    message: 'Namakane wospjetowane zapłaćenja: {{vendors}}',
  },
  'subscription.upcoming': {
    title: 'Přichodne zapłaćenja abonementow',
    message: 'Bórze so wotknihuje: {{charges}}',
  },
  'subscription.upcoming.one': {
    title: 'Přichodne zapłaćenje abonementa',
    message: 'Bórze so wotknihuje: {{charges}}',
  },
  'tax.threshold.warning': {
    title: 'Prag registracije MwSt.',
    message: 'Wobrot je {{percentUsed}} % praga registracije {{threshold}} {{currency}} docpěł',
  },
  'tax.threshold.reached': {
    title: 'Prag registracije docpěty',
    message: 'Wobrot je prag registracije {{threshold}} {{currency}} docpěł',
  },
  'tax.deadline.vat': {
    title: 'MwSt.-přiznanje za {{period}} bórze dospěje',
    message: 'MwSt.-přiznanje za {{period}} ({{range}}) dospěje {{dueDate}}.',
  },
  'tax.deadline.vat.overdue': {
    title: 'MwSt.-přiznanje za {{period}} přepadnjene',
    message: 'Dyrbješe so {{dueDate}} podać a njeje podate.',
  },
  'tax.deadline.income': {
    title: 'Dochodowe přiznanje bórze dospěje',
    message: '{{returnName}} za {{taxYear}} dospěje {{dueDate}}',
  },
  'tax.rates.official': {
    title: 'Oficialne sadźby MwSt. so wot wašich rozeznawaja',
    message:
      'Oficialne sadźby MwSt. ({{country}}) so wot wašich rozeznawaja. Přepruwujće je w dawkowych nastajenjach.',
  },
};

export const NOTIFICATION_TRANSLATIONS: Record<string, TranslationMap> = {
  ru,
  en,
  kk,
  de,
  fr,
  es,
  pt,
  tr,
  uk,
  zh,
  pl,
  it,
  sk,
  ja,
  ko,
  hi,
  nl,
  sv,
  vi,
  id,
  da,
  nb,
  nn,
  fi,
  is,
  fo,
  cs,
  bg,
  hr,
  sr,
  sl,
  mk,
  be,
  bs,
  hsb,
};

/** A PDF locked with a password says so and what to do; any other failure is a parsing error. */
export function parsingErrorKey(event: {
  statementName?: string;
  passwordRequired?: boolean;
  fileDamaged?: boolean;
  fileUnreadable?: boolean;
}): NotificationMessageKey {
  if (event.passwordRequired) {
    return event.statementName ? 'parsing.locked.named' : 'parsing.locked';
  }
  if (event.fileDamaged) {
    return event.statementName ? 'parsing.damaged.named' : 'parsing.damaged';
  }
  if (event.fileUnreadable) {
    return event.statementName ? 'parsing.unreadable.named' : 'parsing.unreadable';
  }
  return event.statementName ? 'parsing.error.named' : 'parsing.error';
}

export function renderNotification(
  locale: string,
  key: NotificationMessageKey,
  params: NotificationParams,
  now: Date = new Date(),
): { title: string; message: string } {
  const known = NOTIFICATION_TRANSLATIONS[locale] ? locale : 'en';
  const entry = NOTIFICATION_TRANSLATIONS[known][key];
  const interpolate = (template: string) =>
    template.replace(/\{\{(\w+)\}\}/g, (placeholder, k: string, at: number) => {
      const value = formatParam(params[k], known, now);
      // "due 12 окт." at the end of a sentence must not read "12 окт..".
      return template[at + placeholder.length] === '.' && value.endsWith('.')
        ? value.slice(0, -1)
        : value;
    });
  return { title: interpolate(entry.title), message: interpolate(entry.message) };
}
