import { type Dictionary, t } from 'intlayer';

/** Booking what a transfer lost on the way, from the manual link picker. */
const content = {
  key: 'transferFee',
  content: {
    linkWithFee: t({
      ru: 'Связать и записать разницу {{fee}} как комиссию',
      en: 'Link and book the {{fee}} difference as a fee',
      kk: 'Байланыстырып, {{fee}} айырмасын комиссия ретінде жазу',
      de: 'Verknüpfen und die Differenz von {{fee}} als Gebühr buchen',
      fr: "Lier et enregistrer l'écart de {{fee}} comme frais",
      es: 'Vincular y registrar la diferencia de {{fee}} como comisión',
      pt: 'Vincular e registar a diferença de {{fee}} como taxa',
      tr: 'Bağla ve {{fee}} farkını ücret olarak kaydet',
      uk: "Зв'язати й записати різницю {{fee}} як комісію",
      zh: '关联，并将 {{fee}} 的差额记为手续费',
      pl: 'Połącz i zaksięguj różnicę {{fee}} jako opłatę',
      it: 'Collega e registra la differenza di {{fee}} come commissione',
      sk: 'Prepojiť a zaúčtovať rozdiel {{fee}} ako poplatok',
      ja: 'リンクして、差額 {{fee}} を手数料として記録',
      ko: '연결하고 차액 {{fee}}을(를) 수수료로 기록',
      hi: 'जोड़ें और {{fee}} के अंतर को शुल्क के रूप में दर्ज करें',
      nl: 'Koppelen en het verschil van {{fee}} als kosten boeken',
      sv: 'Länka och bokför skillnaden på {{fee}} som avgift',
      vi: 'Liên kết và ghi khoản chênh lệch {{fee}} là phí',
      id: 'Tautkan dan catat selisih {{fee}} sebagai biaya',
      da: 'Sammenkæd og bogfør forskellen på {{fee}} som gebyr',
      nb: 'Koble og bokfør differansen på {{fee}} som gebyr',
      nn: 'Kopl og bokfør differansen på {{fee}} som gebyr',
      fi: 'Yhdistä ja kirjaa {{fee}} erotus maksuksi',
      is: 'Tengja og bóka muninn upp á {{fee}} sem gjald',
      fo: 'Tengja og bókføra munin upp á {{fee}} sum gjald',
      cs: 'Propojit a zaúčtovat rozdíl {{fee}} jako poplatek',
      bg: 'Свържи и запиши разликата от {{fee}} като такса',
      hr: 'Poveži i knjiži razliku od {{fee}} kao naknadu',
      sr: 'Повежи и књижи разлику од {{fee}} као накнаду',
      sl: 'Poveži in knjiži razliko {{fee}} kot provizijo',
      mk: 'Поврзи и запиши ја разликата од {{fee}} како провизија',
      be: 'Звязаць і запісаць розніцу {{fee}} як камісію',
      bs: 'Poveži i knjiži razliku od {{fee}} kao naknadu',
      hsb: 'Zwjazać a rozdźěl {{fee}} jako popłatk zawjesć',
    }),
  },
} satisfies Dictionary;

export default content;
