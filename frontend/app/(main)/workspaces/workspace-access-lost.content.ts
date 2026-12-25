import { type Dictionary, t } from 'intlayer';

/** Shown once on the workspaces page after the open workspace refused this account. */
const content = {
  key: 'workspaceAccessLost',
  content: {
    notice: t({
      ru: 'У вас больше нет доступа к открытому пространству: его удалили, или владелец либо администратор убрал вас из него.',
      en: 'You no longer have access to the workspace that was open: it was deleted, or an owner or admin removed you from it.',
      kk: 'Ашық тұрған кеңістікке енді қолжетімділігіңіз жоқ: ол жойылды немесе иесі не әкімшісі сізді одан шығарды.',
      de: 'Sie haben keinen Zugriff mehr auf den geöffneten Arbeitsbereich: Er wurde gelöscht, oder ein Eigentümer oder Administrator hat Sie daraus entfernt.',
      fr: "Vous n'avez plus accès à l'espace de travail ouvert : il a été supprimé, ou un propriétaire ou un administrateur vous en a retiré.",
      es: 'Ya no tienes acceso al espacio de trabajo que estaba abierto: se eliminó, o un propietario o administrador te quitó de él.',
      pt: 'Você não tem mais acesso ao espaço de trabalho que estava aberto: ele foi excluído, ou um proprietário ou administrador removeu você dele.',
      tr: 'Açık olan çalışma alanına artık erişiminiz yok: silindi ya da bir sahip veya yönetici sizi çıkardı.',
      uk: 'Ви більше не маєте доступу до відкритого простору: його видалили, або власник чи адміністратор прибрав вас із нього.',
      zh: '你已无法访问刚才打开的工作区：它已被删除，或所有者或管理员已将你移出。',
      pl: 'Nie masz już dostępu do otwartego obszaru roboczego: został usunięty albo właściciel lub administrator Cię z niego usunął.',
      it: "Non hai più accesso all'area di lavoro che era aperta: è stata eliminata, oppure un proprietario o un amministratore ti ha rimosso.",
      sk: 'K otvorenému pracovnému priestoru už nemáte prístup: bol odstránený alebo vás z neho odstránil vlastník či správca.',
      ja: '開いていたワークスペースにアクセスできなくなりました。削除されたか、オーナーまたは管理者があなたを外しました。',
      ko: '열려 있던 워크스페이스에 더 이상 접근할 수 없습니다. 삭제되었거나 소유자 또는 관리자가 회원님을 제거했습니다.',
      hi: 'खुले कार्यक्षेत्र तक अब आपकी पहुँच नहीं है: उसे हटा दिया गया, या किसी स्वामी या व्यवस्थापक ने आपको उससे हटा दिया।',
      nl: 'Je hebt geen toegang meer tot de geopende werkruimte: die is verwijderd, of een eigenaar of beheerder heeft je eruit gehaald.',
      sv: 'Du har inte längre åtkomst till arbetsytan som var öppen: den har tagits bort, eller så har en ägare eller administratör tagit bort dig från den.',
      vi: 'Bạn không còn quyền truy cập không gian làm việc đang mở: nó đã bị xóa, hoặc chủ sở hữu hay quản trị viên đã xóa bạn khỏi đó.',
      id: 'Anda tidak lagi memiliki akses ke ruang kerja yang terbuka: ruang kerja itu dihapus, atau pemilik atau admin mengeluarkan Anda.',
      da: 'Du har ikke længere adgang til det åbne arbejdsrum: det er slettet, eller en ejer eller administrator har fjernet dig fra det.',
      nb: 'Du har ikke lenger tilgang til arbeidsrommet som var åpent: det er slettet, eller en eier eller administrator har fjernet deg fra det.',
      nn: 'Du har ikkje lenger tilgang til arbeidsrommet som var ope: det er sletta, eller ein eigar eller administrator har fjerna deg frå det.',
      fi: 'Sinulla ei ole enää pääsyä avoinna olleeseen työtilaan: se poistettiin, tai omistaja tai ylläpitäjä poisti sinut siitä.',
      is: 'Þú hefur ekki lengur aðgang að vinnurýminu sem var opið: því var eytt, eða eigandi eða stjórnandi fjarlægði þig úr því.',
      fo: 'Tú hevur ikki longur atgongd til arbeiðsrúmið, sum var opið: tað er strikað, ella ein eigari ella umsitari hevur tikið teg úr tí.',
      cs: 'K otevřenému pracovnímu prostoru už nemáte přístup: byl smazán, nebo vás z něj odebral vlastník či správce.',
      bg: 'Вече нямате достъп до отвореното работно пространство: то е изтрито или собственик или администратор ви е премахнал от него.',
      hr: 'Više nemate pristup otvorenom radnom prostoru: izbrisan je ili vas je vlasnik ili administrator uklonio iz njega.',
      sr: 'Више немате приступ отвореном радном простору: обрисан је или вас је власник или администратор уклонио из њега.',
      sl: 'Do odprtega delovnega prostora nimate več dostopa: izbrisan je bil ali pa vas je lastnik ali skrbnik odstranil iz njega.',
      mk: 'Веќе немате пристап до отворениот работен простор: избришан е или сопственик или администратор ве отстранил од него.',
      be: 'У вас больш няма доступу да адкрытай прасторы: яе выдалілі, або ўладальнік ці адміністратар прыбраў вас з яе.',
      bs: 'Više nemate pristup otvorenom radnom prostoru: izbrisan je ili vas je vlasnik ili administrator uklonio iz njega.',
      hsb: 'Nimaće hižo přistup k wočinjenemu dźěłowemu rumej: je so zhašał abo je was wobsedźer abo administrator z njeho wotstronił.',
    }),
  },
} satisfies Dictionary;

export default content;
