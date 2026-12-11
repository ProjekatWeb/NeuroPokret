# NeuroPokret

Neurološki pregled pokreta preko obične kamere, direktno u pregledaču. Bez servera, bez snimanja videa.

Grupni projekat iz predmeta Savremene tehnologije na Univerzitetu Donja Gorica.
Autorke: Sara Minić (FIST 24/079) i Jelena Zarubica (24/065).

> **NeuroPokret nije medicinski uređaj i ne postavlja dijagnozu.** Namjena aplikacije je edukacija i praćenje trenda iste osobe kroz vrijeme.

## Šta aplikacija radi

| Modul | Test | Metrike |
|---|---|---|
| A (Sara) | Kucanje prstima, 10 ili 15 s | broj kucanja, frekvencija, amplituda (razmak 4–8 / razmak 0–9), ritam (CV razmaka), promjena amplitude i brzine (posljednja naspram prve trećine), zastoji |
| B (Jelena) | Podizanje ruke u stranu (rame) | ugao 23–11–13 u stepenima, ponavljanja, najveći raspon, dostignut cilj, ujednačenost, ocjena kvaliteta |
| B (Jelena) | Savijanje lakta | fleksija = 180° − ugao 11–13–15, ponavljanja, raspon, kvalitet |

Aplikacija ima tri ekrana:

1. **Početna**: šifra osobe, izbor testa, uputstvo sa slikom i podešavanja (pragovi, cilj, trajanje).
2. **Mjerenje**: kamera uživo sa skeletom, kalibracija, odbrojavanje, brojevi i grafikon uživo, FPS i procenat prepoznatih kadrova, glasno brojanje ponavljanja.
3. **Rezultati**: metrike, grafikon, poređenje sa prethodnim mjerenjem, istorija i napredak po danima, PDF izvještaj, provjera tačnosti (ručno brojanje, uglovi sa fotografije, ponovljivost), izvoz u CSV i brisanje svih podataka.

**Demo režim** (štikliranje na početnom ekranu) pušta unaprijed snimljene nizove tačaka kroz iste algoritme, tako da odbrana ne zavisi od svjetla i kamere u sali.

## Pokretanje

Kamera u pregledaču radi samo preko `https` ili na `localhost` adresi.

**Lokalno:**
```bash
cd neuropokret
python3 -m http.server 8000
# otvoriti http://localhost:8000
```

**Objava na GitHub Pages:**
1. Napraviti javni repozitorijum i u njega postaviti sadržaj ovog foldera (`index.html` u korijenu).
2. Otvoriti Settings → Pages → Source: *Deploy from a branch*, a zatim izabrati branch `main` i folder `/ (root)`.
3. Poslije otprilike minut aplikacija je dostupna na `https://<korisnik>.github.io/<repo>/`. Adresa ima https, pa kamera radi i na telefonu.

Nema build koraka ni `npm install`. Pri prvom uključivanju kamere pregledač sa CDN-a preuzima MediaPipe Tasks Vision (verzija 0.10.14) i modele (`hand_landmarker`, `pose_landmarker_lite`). Za to je potreban internet. Slika se ne šalje nikuda.

## Struktura

```
index.html          tri ekrana
css/style.css       izgled, mobilni prikaz, stilovi za štampu (PDF)
js/metrics.js       sva matematika (bez DOM-a, može se testirati u Node-u)
js/tracker.js       getUserMedia + MediaPipe detectForVideo, demo plejer, crtanje skeleta
js/demo.js          snimljeni (sintetički) nizovi tačaka sa poznatim tačnim brojem
js/app.js           tok mjerenja, ekrani, istorija, provjera tačnosti, CSV
js/report.js        izvještaj za ljekara ili fizioterapeuta (štampa → „Sačuvaj kao PDF")
js/charts.js        mali grafikon na canvas elementu, bez spoljnih biblioteka
js/db.js            IndexedDB (samo brojevi)
js/common.js        nazivi testova, formatiranje i redovi metrika
tests/metrics.test.mjs  automatski test algoritama na demo nizovima
```

## Metodologija

**Kucanje prstima.** Za svaki kadar aplikacija računa amplitudu `a = |P4 − P8| / |P0 − P9|`. U imeniocu je veličina šake, pa rezultat ne zavisi od udaljenosti od kamere. Koordinata x se množi odnosom širine i visine slike. Signal se izgladi pokretnim prosjekom od 3 kadra. Kucanje se broji pomoću dva praga (histereza): signal mora preći prag *otvoreno*, a zatim pasti ispod praga *zatvoreno*. Pragovi su na 35 % i 65 % raspona između zatvorene i otvorene šake. Raspon se uzima iz kalibracije, a bez nje iz 5. i 95. percentila signala.
- ritam = koeficijent varijacije razmaka između kucanja (SD / prosjek · 100 %)
- promjena amplitude = (prosjek u posljednjoj trećini − prosjek u prvoj trećini) / prosjek u prvoj trećini
- zastoj = razmak između dva kucanja duži od zadate granice (podrazumijevano 600 ms)

**Uglovi.** Ugao u tački B je ugao između vektora BA i BC: `acos(BA·BC / |BA||BC|)`. Za rame se koriste tačke 23, 11 i 13 (desna strana 24, 12, 14), pa je 0° kad je ruka uz tijelo. Za lakat se računa 180° − ugao 11–13–15, pa je 0° kad je ruka ispružena, kao kod goniometra. Ponavljanje se broji kad ugao pređe gornji, pa donji prag. Za svako ponavljanje bilježi se vrh, trajanje i broj promjena smjera (sa histerezom od 4°). Pokret je ujednačen ako ima tačno jednu promjenu smjera, gore pa dolje.
- ocjena kvaliteta = 50 % · udio ponavljanja koja su dostigla cilj + 25 % · udio ujednačenih + 25 % · stalnost raspona (CV vrhova: 0 % daje 100, 20 % ili više daje 0)

Pragovi (≤ 1 kucanje, ≈ 10°, podrazumijevani pragovi ugla) su hipoteze koje treba provjeriti na volonterima.

## Provjera tačnosti

- `node tests/metrics.test.mjs` provjerava algoritme na demo nizovima sa poznatim tačnim brojem. Trenutni rezultat: kucanje 39 naspram 38 i 20 naspram 21 (oba u granici ±1). Ponavljanja su tačna (6 od 6), a vrhovi uglova odstupaju najviše 6,4°.
- Na ekranu **Rezultati → Provjera tačnosti** upisuje se ručno prebrojan broj kucanja za svako mjerenje. Aplikacija računa prosječnu apsolutnu razliku i procenat mjerenja u granici ±1.
- Za uglove se tokom vježbe klikne **📐 Zabilježi ugao** u trenutku fotografisanja poze, a zatim se upiše ugao izmjeren na fotografiji. Aplikacija računa prosječnu apsolutnu grešku i sistematsko odstupanje. Fotografija se briše odmah poslije upisa.
- Ponovljivost se računa iz posljednja 3 mjerenja iste osobe i istog testa (prosjek, SD, CV).
- **Izvezi CSV** daje tabelu za pisani rad.

## Privatnost (GDPR, član 9)

- Kadrovi kamere se obrađuju u memoriji i odmah odbacuju. Aplikacija ne snima i ne čuva sliku ni video.
- U IndexedDB ovog pregledača čuvaju se samo izračunati brojevi i nizovi amplitude ili ugla, pod šifrom (npr. V01), bez imena.
- Nema servera, naloga ni slanja podataka. **Obriši sve podatke** briše cijelu bazu i podešavanja.

## Ograničenja

- Na tačnost utiču osvjetljenje, ugao kamere, odjeća, zaklonjena šaka i pozadina boje kože.
- Mjerenje je 2D, iz jedne kamere. Pokret prema kameri ili od nje skraćuje razmake i uglove, pa lakat treba savijati u ravni ekrana.
- Pri manje od oko 15–24 slike u sekundi brzo kucanje može biti propušteno. Aplikacija prikazuje FPS i upozorava kad je nizak.
- Literatura za MediaPipe navodi grešku uglova od nekoliko do oko 9° u odnosu na marker sisteme.
- Zvanična stavka 3.4 skale MDS-UPDRS traži 10 kucanja. Ovdje je test vremenski (10 s), dakle sopstveni protokol.
- Demo nizovi su sintetički i služe za prikaz i automatski test, ne kao klinički podaci.
- Aplikacija ne postavlja dijagnozu i nikad ne tvrdi da neko ima bolest.
