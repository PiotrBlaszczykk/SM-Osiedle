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

## Koszt renderowania 3D

Po `npm install` uruchom `npm run bench:render`. Potrzebny jest lokalny Google Chrome z WebGL 2.
Skrypt uruchamia trzy przeloty w trybie `high` przy 1854 × 936 px i DPR 1. W każdym pomija intro, rozgrzewa scenę przez 20 klatek i mierzy kolejne 210. Czas obejmuje pracę CPU, GPU i synchronizację przez odczyt jednego piksela. Wyniki dotyczą samej sceny 3D.

**Im mniej punktów, tym lepiej.** Wynik to 1000 × mediana średnich czasów klatki z trzech przelotów / czas bazowy.
Domyślne 1000 punktów odpowiada 51,18 ms na `c5b8393` w Chrome 158 na AMD Radeon Graphics (Renoir).
Porównuj wyniki na tym samym GPU i przy podobnym obciążeniu. Własny czas bazowy w ms możesz podać przez `npm run bench:render -- 51.18`.

## Wdrożenie na Vercel
Repozytorium zawiera gotową konfigurację `vercel.json` oraz `.nvmrc` (Node 22).
- **Przez GitHub**: wypchnij repozytorium i połącz je w panelu Vercel (framework Vite wykrywa się automatycznie, katalog wyjściowy `dist`).
- **Z terminala**: uruchom `npx vercel` w katalogu projektu.

## Edycja treści spółdzielni
Dane kontaktowe, zarząd, przykładowe ogłoszenia i lista dokumentów znajdują się w jednym pliku: `src/content.js`. Przed publikacją uzupełnij pola oznaczone `TODO` (telefon, e-mail, godziny przyjęć, pogotowie techniczne, numer konta) oraz podmień przykładowe ogłoszenia.
