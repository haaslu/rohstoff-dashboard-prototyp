-- Teuerung China (IMF WEO) als Kostentreiber für den Teuerungsrechner
insert into public.materials (id, name, sort, color, news_query, data_note) values
('china','Kosten China',10,'#555555','("China inflation" OR "China CPI" OR "China wages" OR "China factory prices" OR "China PPI")','Teuerung China als Proxy für Löhne und lokale Kosten der Hersteller.');
insert into public.series (id, material_id, name, unit, currency, frequency, kind, is_proxy, source, source_url, source_key, note, sort) values
('cn_cpi_imf','china','Konsumentenpreise China (IMF WEO)','Index 2019=100',null,'jährlich (monatlich interpoliert)','auto',true,'IMF World Economic Outlook','https://www.imf.org/external/datamapper/PCPIPCH@WEO/CHN','PCPIPCH:CHN','Jahresteuerung, gleichmässig auf Monate verteilt. Laufendes Jahr = IMF-Schätzung.',1);
select cron.unschedule('ingest-daily');
select cron.schedule('ingest-daily', '15 5 * * *', $$select private.run_ingest('fx,fred,imf,news')$$);
