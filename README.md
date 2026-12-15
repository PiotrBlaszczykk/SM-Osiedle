# Spółdzielnia Mieszkaniowa „Osiedle” w Lasowicach Wielkich

Nowoczesna, minimalistyczna strona wizytówka w kolorystyce czerni i połyskującego srebra, zbudowana wokół interaktywnej makiety 3D całego osiedla przy ul. Osiedle w Lasowicach Wielkich (woj. opolskie) na bazie rzeczywistych obrysów z OpenStreetMap.

## Najważniejsze funkcje
- **Realistyczna makieta 3D osiedla** (Three.js + własne shadery GLSL): 4 bloki mieszkalne, 3 szeregi garaży, animowany plac zabaw (huśtawki, karuzela, zjeżdżalnia, kopuła), drogi, ruchome auta i fasetowany las.
- **Przelot kamery sterowany przewijaniem** (Lenis + Catmull-Rom 3D curve): płynny lot od panoramy całego osiedla, przez przestrzeń między blokami, nad placem zabaw, alejką między garażami aż po finałowy odlot.
- **Efekty świetlne**: fala skanowania budująca makietę przy wejściu, wędrujący po makiecie pas srebrnego połysku, miękki bloom oraz delikatna telemetria lotu (współrzędne i wysokość).
- **Czytelność i dostępność**: wysoki kontrast na ciemnych panelach ze szkła matowego, przełącznik powiększenia tekstu (`A+`), wyłącznik animacji (`Wyłącz animacje` + obsługa `prefers-reduced-motion`) oraz automatyczne obniżanie jakości 3D na słabszych urządzeniach.

## Uruchomienie lokalnie (WSL)

```bash
cd ~/workspace/sm-lasowice
nvm use
npm install
npm run dev
```

Strona będzie dostępna pod adresem `http://localhost:5173`.

Podgląd wersji produkcyjnej (identycznej jak na Vercel):

```bash
npm run build
npm run preview
```

## Wdrożenie na Vercel
Repozytorium zawiera gotową konfigurację `vercel.json` oraz `.nvmrc` (Node 22).
- **Przez GitHub**: wypchnij repozytorium i połącz je w panelu Vercel (framework Vite wykrywa się automatycznie, katalog wyjściowy `dist`).
- **Z terminala**: uruchom `npx vercel` w katalogu projektu.

## Edycja treści spółdzielni
Dane kontaktowe, zarząd, przykładowe ogłoszenia i lista dokumentów znajdują się w jednym pliku: `src/content.js`. Przed publikacją uzupełnij pola oznaczone `TODO` (telefon, e-mail, godziny przyjęć, pogotowie techniczne, numer konta) oraz podmień przykładowe ogłoszenia.
