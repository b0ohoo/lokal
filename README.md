# Lokal

Stremio addon koji, kad stisneš film ili epizodu, pretraži tvoje lokalne foldere i ako datoteka postoji vrati HTTP stream s tvog servera.

Addon **nema katalog**. Koristiš običan Stremio (Cinemeta): otvoriš film/epizodu, addon dobije IMDb ID (`tt1375666` ili `tt0903747:1:2`) i traži tu datoteku na disku.

## Preduvjet: tvoje naming sheme

Stremio (Cinemeta) šalje **IMDb** ID (`tt1375666` ili `tt0903747:1:2`). Addon to veže na tvoje mape ovako:

**Filmovi (Radarr)** — TMDB u imenu mape:

```
{Movie CleanTitle} ({Release Year}) {tmdb-{TmdbId}}
Inception (2010) {tmdb-27205}/Inception (2010).mkv
```

Stremio i dalje šalje `tt…`. Addon zato:

1. iz mape čita `{tmdb-27205}` i `Naslov (Godina)`
2. preko Cinemete (i opcionalno `TMDB_API_KEY`) pretvara IMDb → TMDB / naslov+godina
3. ako Radarr ima `.nfo` s `<imdbid>`, koristi i to (radi i offline)

**Serije (Sonarr)** — IMDb u imenu mape:

```
{Series TitleYear} {imdb-{ImdbId}}
Breaking Bad (2008) {imdb-tt0903747}/Season 01/Breaking Bad - S01E02 - Cat's in the Bag.mkv
```

IMDb ID mora biti negdje u putanji (mapa serije). Epizoda mora biti u imenu datoteke:

- `S01E02`, `s01e02`, `S1E2`
- `1x02`
- double: `S01E03-E04`

Video: `mkv`, `mp4`, `avi`, `m4v`, `webm`, `mov`, `wmv`, `ts`, `m2ts`.

Sidecar titlovi pored videa (`ime.hr.srt`, `ime.en.srt`) šalju se uz stream.

## Zašto nije `express.static` po imenu datoteke

Radarr/Sonarr drže fileove u podmapama. URL samo s basenameom (`/stream-file/movies/Inception.mkv`) **ne radi** za ugniježđene putanje i sudara se kad dva filma imaju isto ime. Addon zato servira `/play/<token>` (hash pune putanje) s HTTP Range (seek).

## Okolina

| Varijabla | Default | Opis |
| --- | --- | --- |
| `PORT` | `7555` | Port |
| `HOST` | `0.0.0.0` | Bind adresa |
| `MOVIES_DIR` | `/media/movies` | Filmovi; više putanja odvoji `:` |
| `SERIES_DIR` | `/media/series` | Serije; više putanja odvoji `:` |
| `ADDON_PUBLIC_URL` | (Host header) | Javni URL, npr. `https://addon.lolo.casa` |
| `SCAN_INTERVAL_MS` | `300000` | Rescan; `0` = samo pri startu |
| `ADDON_NAME` | `Lokal` | Ime u Stremiu |
| `TMDB_API_KEY` | | Opcionalno, točniji IMDb→TMDB lookup za filmove |

Indeks se gradi pri startu i periodički. `POST /rescan` forsira novo skeniranje. `GET /health` pokazuje brojke.

## Docker

1. U `docker-compose.yml` stavi stvarne host putanje i `ADDON_PUBLIC_URL`.
2. `docker compose up -d --build`
3. Cloudflare tunel: `addon.lolo.casa` → `http://lokal:7555` (ista Docker mreža, bez publish porta).
4. U Stremio addone zalijepi:

```
https://addon.lolo.casa/manifest.json
```

Lokalno bez tunela (samo LAN):

```
http://IP-SERVERA:7555/manifest.json
```

Tada `ADDON_PUBLIC_URL` mora biti taj isti URL koji vidi Stremio klijent (ne `localhost` ako gledaš s telefona).

## Dev

```bash
npm install
npm test
MOVIES_DIR=./tmp/movies SERIES_DIR=./tmp/series ADDON_PUBLIC_URL=http://127.0.0.1:7555 npm start
```

## Bitno za Stremio

- Klijent mora moći HTTP-om dohvatiti `ADDON_PUBLIC_URL` (telefon van kuće = javni HTTPS, ne `192.168...`).
- MKV na web Stremiu često ne svira; desktop / Android / TV klijenti rade.
- Ako stream ne izađe, gledaj log kontejnera i `GET /health`. Za filmove addon mora moći dohvatiti Cinemetu (`v3-cinemeta.strem.io`) ili imati `TMDB_API_KEY` / `.nfo` s IMDb ID-om. Za serije mora postojati `{imdb-tt...}` u putanji.
