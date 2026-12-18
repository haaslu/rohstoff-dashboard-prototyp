-- Stammdaten: Materialien (inkl. News-Suchbegriffe) und Zeitreihen.
insert into public.materials (id, name, sort, color, news_query, data_note) values
('baumwolle','Baumwolle',1,'#2a78b6','("cotton prices" OR "cotton market" OR "cotton crop" OR "cotton futures")','Gute Gratis-Datenlage: IMF-Monatspreis (Cotlook A-Index) via FRED.'),
('merino','Merinowolle',2,'#7a5ba8','("wool prices" OR "wool market" OR AWEX OR "wool auction" OR "merino prices" OR woolgrowers OR "wool sales")','IMF-Monatspreis feine Wolle via FRED. AWEX EMI und RWS-Prämie manuell (Woolmark-Wochenbericht, Cape Wools).'),
('kaschmir','Kaschmir',3,'#b0623a','("cashmere prices" OR "cashmere goats" OR "cashmere fibre" OR "cashmere fiber" OR "cashmere industry" OR "Mongolia cashmere" OR "Inner Mongolia cashmere")','Keine freie Zeitreihe. Manuelle Erfassung (Lieferanten, Fachpresse).'),
('seide','Seide',4,'#c49a1c','("raw silk" OR "silk prices" OR "silk industry" OR "silk production" OR sericulture OR "silk cocoon")','Keine freie Zeitreihe. Manuelle Erfassung.'),
('leinen','Leinen / Flachs',5,'#5d8c3a','("flax fibre" OR "flax fiber" OR "linen industry" OR "flax prices" OR "European flax" OR "flax harvest")','Keine freie Zeitreihe. Manuelle Erfassung.'),
('polyester','Polyester',6,'#3a8c8c','("polyester staple fiber" OR "polyester prices" OR "PTA prices" OR "polyester yarn")','Proxy: Brent-Rohöl (IMF via FRED). Faserpreis China manuell.'),
('viskose','Viskose',7,'#a34a7a','("viscose prices" OR "viscose staple fibre" OR "viscose staple fiber" OR "dissolving pulp")','Proxy: US-Produzentenpreisindex Zellstoff (FRED). Faserpreis China manuell.'),
('leder','Leder',8,'#7a5a3a','("leather prices" OR "hides and skins" OR "leather industry" OR "rawhide prices" OR tannery OR tanneries)','IMF-Monatspreis Rinderhäute via FRED.'),
('waehrung','Wechselkurse',9,'#555555','("yuan" AND ("dollar" OR "renminbi")) OR ("Swiss franc" AND "dollar")','Tageskurse EZB via Frankfurter API.');

insert into public.series (id, material_id, name, unit, currency, frequency, kind, is_proxy, source, source_url, source_key, note, sort) values
('cotton_imf','baumwolle','Baumwolle, Cotlook A-Index (IMF)','US-Cent/lb','USD','monatlich','auto',false,'FRED','https://fred.stlouisfed.org/series/PCOTTINDUSDM','PCOTTINDUSDM','Monatsdurchschnitt, Faser (nicht Garn).',1),
('wool_fine_imf','merino','Wolle fein, 19 Mikron (IMF)','US-Cent/kg','USD','monatlich','auto',false,'FRED','https://fred.stlouisfed.org/series/PWOOLFUSDM','PWOOLFUSDM','Australische Merino-Rohwolle, Monatsdurchschnitt.',1),
('wool_awex_emi','merino','AWEX Eastern Market Indicator','AU-Cent/kg','AUD','wöchentlich','manual',false,'Woolmark-Wochenbericht','https://www.wool.com/market-intelligence/','','Manuell aus dem Woolmark-Wochenbericht übertragen.',2),
('wool_rws_premium','merino','RWS-Prämie Merino (Cape Wools)','ZA-Cent/kg','ZAR','wöchentlich','manual',false,'Cape Wools SA','https://www.capewools.co.za/','','Nachhaltigkeit: Aufpreis RWS-zertifiziert gegenüber konventionell.',3),
('cashmere_manual','kaschmir','Kaschmir entgrannt, China/Mongolei','USD/kg','USD','unregelmässig','manual',false,'Manuell','','','Quelle bei jedem Eintrag im Kommentar angeben.',1),
('silk_manual','seide','Rohseide 3A, China','USD/kg','USD','unregelmässig','manual',false,'Manuell','','','Quelle bei jedem Eintrag im Kommentar angeben.',1),
('flax_manual','leinen','Flachs-Langfaser, Europa','EUR/t','EUR','unregelmässig','manual',false,'Manuell','','','Quelle bei jedem Eintrag im Kommentar angeben.',1),
('brent_imf','polyester','Brent-Rohöl (IMF) – Proxy','USD/Barrel','USD','monatlich','auto',true,'FRED','https://fred.stlouisfed.org/series/POILBREUSDM','POILBREUSDM','Rohstoffbasis für PTA/MEG. Nur Tendenz, kein Faserpreis.',1),
('psf_manual','polyester','Polyester-Stapelfaser, China','CNY/t','CNY','unregelmässig','manual',false,'Manuell','','','Quelle bei jedem Eintrag im Kommentar angeben.',2),
('pulp_ppi','viskose','Zellstoff, US-Produzentenpreisindex – Proxy','Index 1982=100',null,'monatlich','auto',true,'FRED','https://fred.stlouisfed.org/series/WPU0911','WPU0911','Vorprodukt-Tendenz, kein Viskosepreis.',1),
('vsf_manual','viskose','Viskose-Stapelfaser, China','CNY/t','CNY','unregelmässig','manual',false,'Manuell','','','Quelle bei jedem Eintrag im Kommentar angeben.',2),
('hides_imf','leder','Rinderhäute (IMF)','US-Cent/lb','USD','monatlich','auto',false,'FRED','https://fred.stlouisfed.org/series/PHIDEUSDM','PHIDEUSDM','Rohhäute, Monatsdurchschnitt.',1),
('fx_usd_chf','waehrung','USD/CHF','CHF je USD',null,'täglich','auto',false,'EZB (Frankfurter API)','https://frankfurter.dev','USD:CHF','',1),
('fx_usd_cny','waehrung','USD/CNY','CNY je USD',null,'täglich','auto',false,'EZB (Frankfurter API)','https://frankfurter.dev','USD:CNY','',2),
('fx_cny_chf','waehrung','CNY/CHF','CHF je CNY',null,'täglich','auto',false,'EZB (Frankfurter API), berechnet','https://frankfurter.dev','CNY:CHF','Kreuzkurs aus USD/CHF und USD/CNY.',3);
