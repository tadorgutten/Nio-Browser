// =========================================================
// Nio Browser – bakgrunner til hjemmesiden. Brukes både av hjemmesiden
// (home.html) og av innstillingene i baren (bar.html).
// dark: true = mørk bakgrunn (hvit tekst og lyse ikoner i statuslinjen)
// =========================================================
window.NIO_BGS = [
  { id: 'pastell', name: 'Pastell', dark: false, css:
    'radial-gradient(60% 40% at 10% 8%, #e6d9f7 0%, transparent 70%),' +
    'radial-gradient(55% 38% at 92% 14%, #c9cdf2 0%, transparent 72%),' +
    'radial-gradient(50% 30% at 30% 30%, #dcb9f0 0%, transparent 70%),' +
    'radial-gradient(45% 26% at 4% 56%, #f2b3e2 0%, transparent 70%),' +
    'radial-gradient(40% 22% at 0% 66%, #a9b9f3 0%, transparent 70%),' +
    'radial-gradient(70% 34% at 60% 62%, #e9cbe0 0%, transparent 72%),' +
    'radial-gradient(70% 34% at 18% 92%, #f4ac80 0%, transparent 72%),' +
    'radial-gradient(60% 30% at 96% 90%, #f5bccd 0%, transparent 70%),' +
    'linear-gradient(175deg, #e4dcf4 0%, #d9c3ef 28%, #e8cbe6 55%, #f3c6b4 82%, #f2b99c 100%)' },
  { id: 'solnedgang', name: 'Solnedgang', dark: false, css:
    'radial-gradient(40% 22% at 50% 70%, #fff2c2 0%, #ffd27a 30%, transparent 70%),' +
    'radial-gradient(90% 40% at 50% 100%, #ff7e5f 0%, transparent 70%),' +
    'linear-gradient(180deg, #5b4b9c 0%, #b05a9a 35%, #f07b6b 62%, #ffb36b 82%, #ffd89a 100%)' },
  { id: 'hav', name: 'Hav', dark: false, css:
    'radial-gradient(70% 30% at 20% 10%, #e8fbff 0%, transparent 70%),' +
    'repeating-radial-gradient(ellipse 140% 40% at 50% 120%, rgba(255,255,255,0.18) 0 3px, transparent 3px 34px),' +
    'linear-gradient(180deg, #bfefff 0%, #7fd1ee 35%, #3aa6d0 70%, #1c6fa8 100%)' },
  { id: 'skog', name: 'Skog', dark: true, css:
    'radial-gradient(60% 30% at 70% 15%, rgba(214,255,200,0.55) 0%, transparent 70%),' +
    'linear-gradient(160deg, transparent 55%, rgba(10,40,25,0.55) 55.5%, transparent 80%),' +
    'linear-gradient(200deg, transparent 62%, rgba(8,32,20,0.6) 62.5%),' +
    'linear-gradient(180deg, #a8d8a0 0%, #5fa46d 40%, #2f6b4a 75%, #173d2c 100%)' },
  { id: 'natt', name: 'Stjernenatt', dark: true, css:
    'radial-gradient(1.5px 1.5px at 12% 18%, #fff 50%, transparent 51%),' +
    'radial-gradient(1px 1px at 28% 42%, #fff 50%, transparent 51%),' +
    'radial-gradient(2px 2px at 72% 12%, #fff 50%, transparent 51%),' +
    'radial-gradient(1px 1px at 86% 36%, #fff 50%, transparent 51%),' +
    'radial-gradient(1.5px 1.5px at 56% 28%, #fff 50%, transparent 51%),' +
    'radial-gradient(1px 1px at 40% 8%, #fff 50%, transparent 51%),' +
    'radial-gradient(1px 1px at 8% 60%, #fff 50%, transparent 51%),' +
    'radial-gradient(1.5px 1.5px at 92% 66%, #fff 50%, transparent 51%),' +
    'radial-gradient(1px 1px at 64% 52%, #fff 50%, transparent 51%),' +
    'radial-gradient(60% 40% at 80% 100%, rgba(120,90,255,0.45) 0%, transparent 70%),' +
    'linear-gradient(180deg, #070a1f 0%, #141a45 50%, #2a2464 100%)' },
  { id: 'nordlys', name: 'Nordlys', dark: true, css:
    'radial-gradient(80% 25% at 30% 30%, rgba(80,255,170,0.55) 0%, transparent 70%),' +
    'radial-gradient(70% 22% at 70% 22%, rgba(110,200,255,0.45) 0%, transparent 70%),' +
    'radial-gradient(60% 20% at 55% 45%, rgba(190,110,255,0.4) 0%, transparent 70%),' +
    'linear-gradient(180deg, #04101c 0%, #0b2233 55%, #102a2a 100%)' },
  { id: 'sand', name: 'Sand', dark: false, css:
    'repeating-linear-gradient(170deg, rgba(255,255,255,0.12) 0 2px, transparent 2px 46px),' +
    'radial-gradient(70% 35% at 80% 10%, #fff7e6 0%, transparent 70%),' +
    'linear-gradient(180deg, #f6ead7 0%, #ecd3ae 45%, #d9b384 100%)' },
  { id: 'lavendel', name: 'Lavendel', dark: false, css:
    'radial-gradient(50% 30% at 20% 20%, #f3e8ff 0%, transparent 70%),' +
    'radial-gradient(60% 35% at 85% 70%, #c7b2f2 0%, transparent 70%),' +
    'linear-gradient(180deg, #efe6ff 0%, #d8c8f7 50%, #b9a2ea 100%)' },
  { id: 'kirsebaer', name: 'Kirsebær', dark: false, css:
    'radial-gradient(14px 14px at 18% 22%, rgba(255,255,255,0.75) 50%, transparent 52%),' +
    'radial-gradient(10px 10px at 74% 14%, rgba(255,255,255,0.6) 50%, transparent 52%),' +
    'radial-gradient(18px 18px at 62% 48%, rgba(255,255,255,0.55) 50%, transparent 52%),' +
    'radial-gradient(12px 12px at 26% 72%, rgba(255,255,255,0.6) 50%, transparent 52%),' +
    'radial-gradient(9px 9px at 86% 82%, rgba(255,255,255,0.65) 50%, transparent 52%),' +
    'linear-gradient(180deg, #ffe3ec 0%, #ffc2d6 50%, #ff9fbf 100%)' },
  { id: 'grafitt', name: 'Grafitt', dark: true, css:
    'radial-gradient(70% 40% at 20% 0%, rgba(255,255,255,0.12) 0%, transparent 70%),' +
    'radial-gradient(60% 40% at 100% 100%, rgba(255,140,90,0.25) 0%, transparent 70%),' +
    'linear-gradient(180deg, #2a2b31 0%, #1b1c21 60%, #121317 100%)' },
];
window.nioBg = (id) => window.NIO_BGS.find((b) => b.id === id) || window.NIO_BGS[0];
