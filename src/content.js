// Treści do łatwej edycji przez spółdzielnię.
// Pola oznaczone TODO trzeba uzupełnić prawdziwymi danymi przed publikacją.

export const contact = {
  name: 'Spółdzielnia Mieszkaniowa „Osiedle” w Lasowicach Wielkich',
  address: ['ul. Osiedle 14', '46-282 Lasowice Wielkie', 'pow. kluczborski, woj. opolskie'],
  // Dane rejestrowe z publicznych rejestrów (KRS), do potwierdzenia przez zarząd.
  registry: { NIP: '751-100-47-93', REGON: '531000606', KRS: '0000223861' },
  board: [
    { role: 'Prezes Zarządu', name: 'Dawid Bierawski' },
    { role: 'Zastępca Prezesa', name: 'Damian Paweł Malejki' },
  ],
  phone: null, // TODO: np. '+48 77 000 00 00'
  email: null, // TODO: np. 'biuro@sm-lasowice.pl'
  hours: null, // TODO: np. [['Pon., Śr.', '8:00–15:00'], ['Pt.', '8:00–12:00']]
  emergency: null, // TODO: numer pogotowia technicznego
  bankAccount: null, // TODO: numer konta do opłat
  geo: { lat: 50.87365, lon: 18.2005 },
};

// Przykładowe ogłoszenia (do podmiany na prawdziwe).
export const news = [
  {
    date: '2026-12-10',
    tag: 'Przykład',
    title: 'Odczyt wodomierzy przed końcem roku',
    text: 'Prosimy o udostępnienie mieszkań do odczytu. Dokładne godziny dla klatek 1–12 zostaną wywieszone na tablicach.',
  },
  {
    date: '2026-11-28',
    tag: 'Przykład',
    title: 'Okresowy przegląd instalacji gazowej',
    text: 'Coroczna kontrola szczelności instalacji we wszystkich czterech blokach przy ul. Osiedle.',
  },
  {
    date: '2026-11-15',
    tag: 'Przykład',
    title: 'Zimowe utrzymanie chodników i dojazdów',
    text: 'Odśnieżanie dojść do klatek schodowych oraz alejek przy garażach odbywa się od godziny 6:00.',
  },
];

// Szablon dokumentów do podpięcia plików PDF przez zarząd.
export const documents = [
  { title: 'Statut Spółdzielni Mieszkaniowej „Osiedle”', meta: 'PDF · do uzupełnienia' },
  { title: 'Regulamin porządku domowego', meta: 'PDF · do uzupełnienia' },
  { title: 'Regulamin rozliczania mediów i opłat', meta: 'PDF · do uzupełnienia' },
  { title: 'Wniosek o wydanie zaświadczenia / zgłoszenie zmian', meta: 'PDF · do uzupełnienia' },
];
