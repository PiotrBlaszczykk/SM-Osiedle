import { getMailMode, sendMail, verifyMailConfig } from '../server/mailer.js';

const recipient = process.argv[2]?.trim();

async function main() {
  const mode = getMailMode();
  console.log(`[mail:test] Aktualny tryb poczty: ${mode}`);

  if (mode === 'dev_outbox') {
    console.error('[mail:test] Poczta nie jest skonfigurowana — uzupełnij MAILEROO_API_KEY lub SMTP_HOST w pliku .env (wzór w .env.example).');
    process.exit(1);
  }

  const check = await verifyMailConfig();
  if (!check.ok) {
    console.error('[mail:test] Błąd konfiguracji:', check.error);
    process.exit(1);
  }

  if (mode === 'maileroo_api') {
    console.log(`[mail:test] Konfiguracja Maileroo API v2 OK: ${check.endpoint} (nadawca: ${check.from})`);
  } else {
    console.log(`[mail:test] Połączenie SMTP OK: ${check.host}:${check.port} (nadawca: ${check.from})`);
  }

  if (!recipient) {
    console.log('[mail:test] Aby wysłać testową wiadomość, podaj adres odbiorcy:');
    console.log('            npm run mail:test -- twoj.adres@example.com');
    return;
  }

  const res = await sendMail({
    to: recipient,
    type: 'smtp_test',
    code: '123456',
    subject: 'SM „OSIEDLE” — Test wysyłki poczty (Maileroo)',
    text: [
      'Cześć!',
      '',
      'To jest wiadomość testowa wysłana z backendu SM „OSIEDLE” Lasowice Wielkie przez Maileroo.',
      '',
      'Przykładowy kod weryfikacyjny: 123456',
      '',
      `Tryb: ${mode} | Czas: ${new Date().toISOString()}`,
    ].join('\n'),
  });

  console.log(`[mail:test] Wysłano testowego maila do ${recipient} (mode=${res.mode}, id=${res.messageId || 'brak'}).`);
}

main().catch((err) => {
  console.error('[mail:test] Błąd wysyłki:', err?.message || err);
  if (err?.response) {
    console.error('[mail:test] Odpowiedź serwera:', typeof err.response === 'string' ? err.response : JSON.stringify(err.response));
  }
  process.exit(1);
});
