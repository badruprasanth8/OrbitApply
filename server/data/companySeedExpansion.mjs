/**
 * Company directory seed — expansion wave 2.
 * Additional real companies: Indian startups & unicorns, Bengaluru/India GCCs,
 * Indian IT/consulting/pharma enterprises, and global remote leaders.
 * Same dense tuple format as companySeed.mjs: name|city|country|industry|size|atsPortal|careersHost
 */

const IN = 'India';
const US = 'United States';
const UK = 'United Kingdom';
const DE = 'Germany';

const INDIA_STARTUPS_2 = `
ShareChat|Bengaluru|${IN}|Social Media|midsize|lever|sharechat.com
Dailyhunt|Bengaluru|${IN}|Content Platform|midsize|custom|dailyhunt.com
InMobi|Bengaluru|${IN}|Adtech|midsize|greenhouse|inmobi.com
Glance|Bengaluru|${IN}|Content Platform|midsize|lever|glance.com
MoEngage|Bengaluru|${IN}|Martech|midsize|greenhouse|moengage.com
WebEngage|Mumbai|${IN}|Martech|startup|lever|webengage.com
CleverTap|Mumbai|${IN}|Martech|midsize|greenhouse|clevertap.com
Netcore Cloud|Mumbai|${IN}|Martech|midsize|custom|netcorecloud.com
Leadsquared|Bengaluru|${IN}|SaaS|midsize|lever|leadsquared.com
Whatfix|Bengaluru|${IN}|SaaS|midsize|greenhouse|whatfix.com
Mindtickle|Pune|${IN}|SaaS|midsize|greenhouse|mindtickle.com
Everstage|Chennai|${IN}|SaaS|startup|lever|everstage.com
Wingify|Noida|${IN}|SaaS|midsize|custom|wingify.com
Innovaccer|Noida|${IN}|Healthtech SaaS|midsize|greenhouse|innovaccer.com
Fyle|Bengaluru|${IN}|Fintech SaaS|startup|lever|fylehq.com
GreyOrange|Gurugram|${IN}|Robotics|midsize|greenhouse|greyorange.com
Locus|Bengaluru|${IN}|Logistics SaaS|startup|lever|locus.sh
Shiprocket|New Delhi|${IN}|Logistics|midsize|lever|shiprocket.in
Delhivery|Gurugram|${IN}|Logistics|enterprise|workday|delhivery.com
Ecom Express|New Delhi|${IN}|Logistics|enterprise|custom|ecomexpress.in
Xpressbees|Pune|${IN}|Logistics|midsize|custom|xpressbees.com
Shadowfax|Bengaluru|${IN}|Logistics|midsize|lever|shadowfax.in
Porter|Bengaluru|${IN}|Logistics|midsize|lever|porter.in
BlackBuck|Bengaluru|${IN}|Logistics|midsize|lever|blackbuck.com
Cars24|Gurugram|${IN}|Auto Commerce|midsize|lever|cars24.com
Spinny|Gurugram|${IN}|Auto Commerce|midsize|lever|spinny.com
CarDekho|Gurugram|${IN}|Auto Commerce|midsize|custom|cardekho.com
Droom|Gurugram|${IN}|Auto Commerce|midsize|custom|droom.in
Rivigo|Gurugram|${IN}|Logistics|midsize|custom|rivigo.com
NoBroker|Bengaluru|${IN}|Proptech|midsize|lever|nobroker.in
Housing.com|Mumbai|${IN}|Proptech|midsize|custom|housing.com
Square Yards|Gurugram|${IN}|Proptech|midsize|custom|squareyards.com
NestAway|Bengaluru|${IN}|Proptech|startup|custom|nestaway.com
Zetwerk|Bengaluru|${IN}|B2B Manufacturing|midsize|lever|zetwerk.com
OfBusiness|Gurugram|${IN}|B2B Commerce|midsize|custom|ofbusiness.com
Infra.Market|Mumbai|${IN}|Construction Tech|midsize|lever|infra.market
Moglix|Noida|${IN}|B2B Commerce|midsize|greenhouse|moglix.com
Industrybuying|New Delhi|${IN}|B2B Commerce|midsize|custom|industrybuying.com
Livspace|Bengaluru|${IN}|Home Interiors|midsize|lever|livspace.com
HomeLane|Bengaluru|${IN}|Home Interiors|startup|custom|homelane.com
Urban Company|Gurugram|${IN}|Home Services|midsize|lever|urbancompany.com
Nykaa|Mumbai|${IN}|Beauty Commerce|enterprise|workday|nykaa.com
Purplle|Mumbai|${IN}|Beauty Commerce|midsize|lever|purplle.com
Mamaearth|Gurugram|${IN}|D2C Beauty|midsize|custom|mamaearth.in
Sugar Cosmetics|Mumbai|${IN}|D2C Beauty|startup|custom|sugarcosmetics.com
Boat|Mumbai|${IN}|Consumer Electronics|midsize|custom|boat-lifestyle.com
Noise|Gurugram|${IN}|Consumer Electronics|midsize|custom|nexxbase.com
Lenskart|Gurugram|${IN}|Retail Tech|midsize|lever|lenskart.com
FirstCry|Pune|${IN}|E-commerce|midsize|custom|firstcry.com
Snapdeal|Gurugram|${IN}|E-commerce|midsize|custom|snapdeal.com
Myntra|Bengaluru|${IN}|Fashion Commerce|enterprise|lever|myntra.com
Ajio|Mumbai|${IN}|Fashion Commerce|enterprise|custom|ajio.com
Tata Cliq|Mumbai|${IN}|Fashion Commerce|enterprise|custom|tatacliq.com
Apna|Mumbai|${IN}|Jobs Platform|startup|lever|apna.co
WorkIndia|Mumbai|${IN}|Jobs Platform|startup|custom|workindia.in
Naukri.com|Noida|${IN}|Jobs Platform|enterprise|custom|naukri.com
Foundit|Noida|${IN}|Jobs Platform|midsize|custom|foundit.in
Cutshort|Pune|${IN}|Jobs Platform|startup|custom|cutshort.io
Embibe|Bengaluru|${IN}|Edtech|midsize|lever|embibe.com
Doubtnut|Gurugram|${IN}|Edtech|startup|custom|doubtnut.com
BrightChamps|Bengaluru|${IN}|Edtech|startup|custom|brightchamps.com
Cuemath|Bengaluru|${IN}|Edtech|startup|lever|cuemath.com
Aakash Educational|New Delhi|${IN}|Edtech|enterprise|custom|aakash.ac.in
Allen Career Institute|Kota|${IN}|Edtech|enterprise|custom|allen.ac.in
Dream Sports|Mumbai|${IN}|Gaming|midsize|lever|dreamsports.in
Dream11|Mumbai|${IN}|Gaming|midsize|lever|dream11.com
Mobile Premier League|Bengaluru|${IN}|Gaming|midsize|lever|mpl.live
Gameskraft|Bengaluru|${IN}|Gaming|midsize|lever|gameskraft.com
Zupee|Gurugram|${IN}|Gaming|startup|lever|zupee.com
Winzo|New Delhi|${IN}|Gaming|startup|custom|winzogames.com
Moonfrog Labs|Bengaluru|${IN}|Gaming|startup|custom|moonfroglabs.com
Nazara Technologies|Mumbai|${IN}|Gaming|midsize|custom|nazara.com
True Balance|Gurugram|${IN}|Fintech|midsize|custom|truebalance.io
Indifi|Gurugram|${IN}|Fintech|startup|custom|indifi.com
Lendingkart|Ahmedabad|${IN}|Fintech|midsize|custom|lendingkart.com
Capital Float|Bengaluru|${IN}|Fintech|midsize|lever|capitalfloat.com
Vivifi India|Hyderabad|${IN}|Fintech|startup|custom|vivifi.in
Scripbox|Bengaluru|${IN}|Wealthtech|startup|lever|scripbox.com
Kuvera|Bengaluru|${IN}|Wealthtech|startup|custom|kuvera.in
smallcase|Bengaluru|${IN}|Wealthtech|startup|lever|smallcase.com
Upstox|Mumbai|${IN}|Wealthtech|midsize|lever|upstox.com
Angel One|Mumbai|${IN}|Wealthtech|midsize|custom|angelone.in
5paisa|Mumbai|${IN}|Wealthtech|startup|custom|5paisa.com
INDmoney|Gurugram|${IN}|Wealthtech|startup|lever|indmoney.com
Wint Wealth|Bengaluru|${IN}|Wealthtech|startup|custom|wintwealth.com
Jar|Bengaluru|${IN}|Fintech|startup|lever|jar.app
OneCard|Pune|${IN}|Fintech|midsize|lever|onecard.in
Uni Cards|Bengaluru|${IN}|Fintech|startup|custom|uni.club
Perfios|Bengaluru|${IN}|Fintech SaaS|midsize|lever|perfios.com
Setu|Bengaluru|${IN}|Fintech API|startup|lever|setu.co
Decentro|Bengaluru|${IN}|Fintech API|startup|custom|decentro.tech
Digio|Bengaluru|${IN}|Fintech API|startup|custom|digio.in
idfy|Mumbai|${IN}|Regtech|midsize|lever|idfy.com
Authbridge|Gurugram|${IN}|Regtech|midsize|custom|authbridge.com
Kaleidofin|Chennai|${IN}|Fintech|startup|custom|kaleidofin.com
Veritas Finance|Chennai|${IN}|NBFC|midsize|custom|veritasfin.in
Five Star Finance|Chennai|${IN}|NBFC|midsize|custom|fivestarfinance.in
Bajaj Finserv|Pune|${IN}|NBFC|enterprise|workday|bajajfinserv.in
Tata Capital|Mumbai|${IN}|NBFC|enterprise|workday|tatacapital.com
Piramal Finance|Mumbai|${IN}|NBFC|enterprise|custom|piramalfinance.com
Cholamandalam Finance|Chennai|${IN}|NBFC|enterprise|custom|cholamandalam.com
Shriram Finance|Chennai|${IN}|NBFC|enterprise|custom|shriramfinance.in
Ujjivan SFB|Bengaluru|${IN}|Banking|enterprise|custom|ujjivansfb.in
Equitas SFB|Chennai|${IN}|Banking|enterprise|custom|equitasbank.in
AU SFB|Jaipur|${IN}|Banking|enterprise|custom|aubank.in
Bandhan Bank|Kolkata|${IN}|Banking|enterprise|custom|bandhanbank.com
IDFC First Bank|Mumbai|${IN}|Banking|enterprise|workday|idfcfirstbank.com
Karnataka Bank|Mangaluru|${IN}|Banking|enterprise|custom|karnatakabank.com
Canara Bank|Bengaluru|${IN}|Banking|enterprise|custom|canarabank.com
Zolve|Bengaluru|${IN}|Fintech|startup|lever|zolve.com
Leap Finance|Bengaluru|${IN}|Fintech|startup|lever|leapfinance.com
Kodo|Mumbai|${IN}|Fintech|startup|custom|kodo.in
Enkash|Mumbai|${IN}|Fintech|startup|custom|enkash.com
Happay|Bengaluru|${IN}|Fintech SaaS|startup|lever|happay.com
Volopay|Bengaluru|${IN}|Fintech SaaS|startup|custom|volopay.com
Vymo|Bengaluru|${IN}|SaaS|midsize|greenhouse|vymo.com
Leena AI|Gurugram|${IN}|HR SaaS|startup|lever|leena.ai
Darwinbox|Hyderabad|${IN}|HR SaaS|midsize|greenhouse|darwinbox.com
Keka HR|Hyderabad|${IN}|HR SaaS|startup|custom|keka.com
ZingHR|Mumbai|${IN}|HR SaaS|midsize|custom|zinghr.com
greytHR|Bengaluru|${IN}|HR SaaS|midsize|custom|greythr.com
Zimyo|Gurugram|${IN}|HR SaaS|startup|custom|zimyo.com
Pazcare|Bengaluru|${IN}|Insurtech|startup|custom|pazcare.com
Plum Benefits|Bengaluru|${IN}|Insurtech|startup|lever|plumhq.com
Onsurity|Bengaluru|${IN}|Insurtech|startup|lever|onsurity.com
InsuranceDekho|Gurugram|${IN}|Insurtech|midsize|custom|insurancedekho.com
Turtlemint|Mumbai|${IN}|Insurtech|midsize|custom|turtlemint.com
100ms|Bengaluru|${IN}|Video Infrastructure|startup|greenhouse|100ms.live
Plivo|Bengaluru|${IN}|CPaaS|midsize|greenhouse|plivo.com
Exotel|Bengaluru|${IN}|CPaaS|midsize|custom|exotel.com
Kaleyra|Bengaluru|${IN}|CPaaS|midsize|custom|kaleyra.com
Gupshup|Mumbai|${IN}|Conversational AI|midsize|greenhouse|gupshup.io
Haptik|Mumbai|${IN}|Conversational AI|midsize|lever|haptik.ai
Uniphore|Chennai|${IN}|Conversational AI|midsize|greenhouse|uniphore.com
Fractal Analytics|Mumbai|${IN}|AI/Analytics|midsize|greenhouse|fractal.ai
Tiger Analytics|Chennai|${IN}|AI/Analytics|midsize|lever|tigeranalytics.com
LatentView Analytics|Chennai|${IN}|AI/Analytics|midsize|custom|latentview.com
Tredence|Gurugram|${IN}|AI/Analytics|midsize|lever|tredence.com
Course5 Intelligence|Mumbai|${IN}|AI/Analytics|midsize|custom|course5i.com
Sigmoid|Bengaluru|${IN}|AI/Analytics|midsize|lever|sigmoid.com
MathCo|Bengaluru|${IN}|AI/Analytics|midsize|lever|themathcompany.com
Weekday|Bengaluru|${IN}|Recruitment Platform|startup|lever|weekday.works
Zepto Now|Mumbai|${IN}|Quick Commerce|midsize|lever|zeptonow.com
Milk Mantra|Bhubaneswar|${IN}|D2C Food|midsize|custom|milkmantra.com
Zopper|Noida|${IN}|Insurtech|midsize|custom|zopper.com
Protean eGov|Mumbai|${IN}|Govtech|enterprise|custom|proteantech.in
`;

const INDIA_GCC_2 = `
Wells Fargo India|Hyderabad|${IN}|Banking GCC|enterprise|workday|wellsfargo.com
JPMorgan Chase India|Mumbai|${IN}|Banking GCC|enterprise|workday|jpmorganchase.com
Morgan Stanley India|Mumbai|${IN}|Banking GCC|enterprise|workday|morganstanley.com
Deutsche Bank India|Pune|${IN}|Banking GCC|enterprise|workday|db.com
Barclays India|Pune|${IN}|Banking GCC|enterprise|workday|barclays.com
HSBC India|Pune|${IN}|Banking GCC|enterprise|workday|hsbc.com
Standard Chartered India|Chennai|${IN}|Banking GCC|enterprise|workday|sc.com
BNP Paribas India|Mumbai|${IN}|Banking GCC|enterprise|workday|bnpparibas.com
NatWest Group India|Chennai|${IN}|Banking GCC|enterprise|workday|natwestgroup.com
UBS India|Pune|${IN}|Banking GCC|enterprise|workday|ubs.com
ANZ Bengaluru|Bengaluru|${IN}|Banking GCC|enterprise|workday|anz.com
DBS Bank India|Hyderabad|${IN}|Banking GCC|enterprise|workday|dbs.com
Northern Trust India|Bengaluru|${IN}|Banking GCC|enterprise|workday|northerntrust.com
State Street India|Bengaluru|${IN}|Banking GCC|enterprise|workday|statestreet.com
BNY Mellon India|Pune|${IN}|Banking GCC|enterprise|workday|bny.com
Fidelity Investments India|Bengaluru|${IN}|Financial Services GCC|enterprise|workday|fidelity.com
Vanguard India|Hyderabad|${IN}|Financial Services GCC|enterprise|workday|vanguard.com
BlackRock India|Gurugram|${IN}|Financial Services GCC|enterprise|workday|blackrock.com
T Rowe Price India|Hyderabad|${IN}|Financial Services GCC|enterprise|workday|troweprice.com
Invesco India|Hyderabad|${IN}|Financial Services GCC|enterprise|workday|invesco.com
Franklin Templeton India|Hyderabad|${IN}|Financial Services GCC|enterprise|workday|franklintempleton.com
Capital Group India|Hyderabad|${IN}|Financial Services GCC|enterprise|workday|capitalgroup.com
Amex India|Gurugram|${IN}|Financial Services GCC|enterprise|workday|americanexpress.com
Visa India|Bengaluru|${IN}|Payments GCC|enterprise|workday|visa.com
Mastercard India|Pune|${IN}|Payments GCC|enterprise|workday|mastercard.com
PayPal India|Chennai|${IN}|Payments GCC|enterprise|workday|paypal.com
Fiserv India|Pune|${IN}|Payments GCC|enterprise|workday|fiserv.com
FIS India|Pune|${IN}|Payments GCC|enterprise|workday|fisglobal.com
Broadridge India|Hyderabad|${IN}|Fintech GCC|enterprise|workday|broadridge.com
Moodys India|Gurugram|${IN}|Data GCC|enterprise|workday|moodys.com
FactSet India|Hyderabad|${IN}|Data GCC|enterprise|workday|factset.com
Morningstar India|Mumbai|${IN}|Data GCC|enterprise|workday|morningstar.com
LSEG India|Bengaluru|${IN}|Data GCC|enterprise|workday|lseg.com
Bloomberg India|Mumbai|${IN}|Data GCC|enterprise|workday|bloomberg.com
Thomson Reuters India|Bengaluru|${IN}|Data GCC|enterprise|workday|thomsonreuters.com
Wolters Kluwer India|Pune|${IN}|Data GCC|enterprise|workday|wolterskluwer.com
Nielsen India|Mumbai|${IN}|Data GCC|enterprise|workday|nielsen.com
IQVIA India|Bengaluru|${IN}|Life Sciences GCC|enterprise|workday|iqvia.com
Parexel India|Hyderabad|${IN}|Life Sciences GCC|enterprise|workday|parexel.com
Syneos Health India|Hyderabad|${IN}|Life Sciences GCC|enterprise|workday|syneoshealth.com
Fortrea India|Mumbai|${IN}|Life Sciences GCC|enterprise|workday|fortrea.com
Medpace India|Mumbai|${IN}|Life Sciences GCC|enterprise|workday|medpace.com
Thermo Fisher India|Bengaluru|${IN}|Life Sciences GCC|enterprise|workday|thermofisher.com
Danaher India|Bengaluru|${IN}|Life Sciences GCC|enterprise|workday|danaher.com
Agilent India|Bengaluru|${IN}|Life Sciences GCC|enterprise|workday|agilent.com
Biocon|Bengaluru|${IN}|Pharma|enterprise|custom|biocon.com
Syngene|Bengaluru|${IN}|Pharma CRO|enterprise|lever|syngeneintl.com
Dr Reddys|Hyderabad|${IN}|Pharma|enterprise|workday|drreddys.com
Aurobindo Pharma|Hyderabad|${IN}|Pharma|enterprise|custom|aurobindo.com
Divis Laboratories|Hyderabad|${IN}|Pharma|enterprise|custom|divislabs.com
Cipla|Mumbai|${IN}|Pharma|enterprise|workday|cipla.com
Sun Pharma|Mumbai|${IN}|Pharma|enterprise|workday|sunpharma.com
Lupin|Mumbai|${IN}|Pharma|enterprise|custom|lupin.com
Glenmark|Mumbai|${IN}|Pharma|enterprise|custom|glenmarkpharma.com
Alkem|Mumbai|${IN}|Pharma|enterprise|custom|alkemlabs.com
Torrent Pharma|Ahmedabad|${IN}|Pharma|enterprise|custom|torrentpharma.com
Zydus|Ahmedabad|${IN}|Pharma|enterprise|custom|zyduslife.com
Intas|Ahmedabad|${IN}|Pharma|enterprise|custom|intaspharma.com
Mankind Pharma|New Delhi|${IN}|Pharma|enterprise|custom|mankindpharma.com
Emcure|Pune|${IN}|Pharma|enterprise|custom|emcure.com
Wockhardt|Mumbai|${IN}|Pharma|enterprise|custom|wockhardt.com
Hetero|Hyderabad|${IN}|Pharma|enterprise|custom|heteroworld.com
AstraZeneca India|Chennai|${IN}|Pharma GCC|enterprise|workday|astrazeneca.com
GSK India|Bengaluru|${IN}|Pharma GCC|enterprise|workday|gsk.com
Sanofi India|Hyderabad|${IN}|Pharma GCC|enterprise|workday|sanofi.com
Novartis India|Hyderabad|${IN}|Pharma GCC|enterprise|workday|novartis.com
Roche India|Pune|${IN}|Pharma GCC|enterprise|workday|roche.com
Merck India|Bengaluru|${IN}|Pharma GCC|enterprise|workday|merckgroup.com
Bayer India|Bengaluru|${IN}|Pharma GCC|enterprise|workday|bayer.com
BASF India|Chennai|${IN}|Chemicals GCC|enterprise|workday|basf.com
Novo Nordisk India|Bengaluru|${IN}|Pharma GCC|enterprise|workday|novonordisk.com
Eli Lilly India|Bengaluru|${IN}|Pharma GCC|enterprise|workday|lilly.com
Takeda India|Bengaluru|${IN}|Pharma GCC|enterprise|workday|takeda.com
Amgen India|Hyderabad|${IN}|Pharma GCC|enterprise|workday|amgen.com
Medtronic India|Hyderabad|${IN}|Medtech GCC|enterprise|workday|medtronic.com
Siemens Healthineers India|Bengaluru|${IN}|Medtech GCC|enterprise|workday|siemens-healthineers.com
GE HealthCare India|Bengaluru|${IN}|Medtech GCC|enterprise|workday|gehealthcare.com
Philips India|Pune|${IN}|Medtech GCC|enterprise|workday|philips.com
Boston Scientific India|Gurugram|${IN}|Medtech GCC|enterprise|workday|bostonscientific.com
Stryker India|Gurugram|${IN}|Medtech GCC|enterprise|workday|stryker.com
Becton Dickinson India|Hyderabad|${IN}|Medtech GCC|enterprise|workday|bd.com
Shell India|Chennai|${IN}|Energy GCC|enterprise|workday|shell.com
BP India|Pune|${IN}|Energy GCC|enterprise|workday|bp.com
ExxonMobil India|Bengaluru|${IN}|Energy GCC|enterprise|workday|exxonmobil.com
TotalEnergies India|Mumbai|${IN}|Energy GCC|enterprise|workday|totalenergies.com
Siemens India|Bengaluru|${IN}|Industrial GCC|enterprise|workday|siemens.com
ABB India|Bengaluru|${IN}|Industrial GCC|enterprise|workday|abb.com
Honeywell India|Bengaluru|${IN}|Industrial GCC|enterprise|workday|honeywell.com
Schneider Electric India|Hyderabad|${IN}|Industrial GCC|enterprise|workday|se.com
Bosch India|Bengaluru|${IN}|Industrial GCC|enterprise|workday|bosch.com
Caterpillar India|Chennai|${IN}|Industrial GCC|enterprise|workday|caterpillar.com
Cummins India|Pune|${IN}|Industrial GCC|enterprise|workday|cummins.com
Eaton India|Pune|${IN}|Industrial GCC|enterprise|workday|eaton.com
Emerson India|Pune|${IN}|Industrial GCC|enterprise|workday|emerson.com
Rockwell Automation India|Pune|${IN}|Industrial GCC|enterprise|workday|rockwellautomation.com
3M India|Bengaluru|${IN}|Industrial GCC|enterprise|workday|3m.com
General Mills India|Mumbai|${IN}|CPG GCC|enterprise|workday|generalmills.com
PepsiCo India|Hyderabad|${IN}|CPG GCC|enterprise|workday|pepsico.com
Coca Cola India|Gurugram|${IN}|CPG GCC|enterprise|workday|coca-colacompany.com
Unilever India|Mumbai|${IN}|CPG GCC|enterprise|workday|unilever.com
Nestle India|Gurugram|${IN}|CPG GCC|enterprise|workday|nestle.com
Mondelez India|Mumbai|${IN}|CPG GCC|enterprise|workday|mondelezinternational.com
Mars India|Hyderabad|${IN}|CPG GCC|enterprise|workday|mars.com
Kimberly Clark India|Pune|${IN}|CPG GCC|enterprise|workday|kimberly-clark.com
Reckitt India|Gurugram|${IN}|CPG GCC|enterprise|workday|reckitt.com
Colgate Palmolive India|Mumbai|${IN}|CPG GCC|enterprise|workday|colgatepalmolive.com
Diageo India|Bengaluru|${IN}|CPG GCC|enterprise|workday|diageo.com
AB InBev India|Bengaluru|${IN}|CPG GCC|enterprise|workday|ab-inbev.com
Volvo India|Bengaluru|${IN}|Automotive GCC|enterprise|workday|volvogroup.com
BMW India|Gurugram|${IN}|Automotive GCC|enterprise|workday|bmw.com
Mercedes Benz R&D India|Pune|${IN}|Automotive GCC|enterprise|workday|mercedes-benz.com
Volkswagen Group India|Pune|${IN}|Automotive GCC|enterprise|workday|volkswagen.com
Continental India|Bengaluru|${IN}|Automotive GCC|enterprise|workday|continental.com
ZF India|Pune|${IN}|Automotive GCC|enterprise|workday|zf.com
Aptiv India|Bengaluru|${IN}|Automotive GCC|enterprise|workday|aptiv.com
Visteon India|Chennai|${IN}|Automotive GCC|enterprise|workday|visteon.com
BorgWarner India|Pune|${IN}|Automotive GCC|enterprise|workday|borgwarner.com
Magna India|Gurugram|${IN}|Automotive GCC|enterprise|workday|magna.com
Forvia India|Pune|${IN}|Automotive GCC|enterprise|workday|forvia.com
Intel India|Bengaluru|${IN}|Semiconductor GCC|enterprise|workday|intel.com
AMD India|Hyderabad|${IN}|Semiconductor GCC|enterprise|workday|amd.com
Nvidia India|Bengaluru|${IN}|Semiconductor GCC|enterprise|workday|nvidia.com
Qualcomm India|Hyderabad|${IN}|Semiconductor GCC|enterprise|workday|qualcomm.com
MediaTek India|Noida|${IN}|Semiconductor GCC|enterprise|workday|mediatek.com
Texas Instruments India|Bengaluru|${IN}|Semiconductor GCC|enterprise|workday|ti.com
Analog Devices India|Bengaluru|${IN}|Semiconductor GCC|enterprise|workday|analog.com
Broadcom India|Bengaluru|${IN}|Semiconductor GCC|enterprise|workday|broadcom.com
Micron India|Hyderabad|${IN}|Semiconductor GCC|enterprise|workday|micron.com
Western Digital India|Bengaluru|${IN}|Semiconductor GCC|enterprise|workday|westerndigital.com
Cadence India|Noida|${IN}|EDA GCC|enterprise|workday|cadence.com
Synopsys India|Hyderabad|${IN}|EDA GCC|enterprise|workday|synopsys.com
Arm India|Bengaluru|${IN}|Semiconductor GCC|enterprise|workday|arm.com
Samsung R&D India|Bengaluru|${IN}|Electronics GCC|enterprise|workday|samsung.com
Sony India|Bengaluru|${IN}|Electronics GCC|enterprise|workday|sony.com
Panasonic India|Chennai|${IN}|Electronics GCC|enterprise|workday|panasonic.com
Dell Technologies India|Bengaluru|${IN}|Hardware GCC|enterprise|workday|dell.com
HP India|Bengaluru|${IN}|Hardware GCC|enterprise|workday|hp.com
Lenovo India|Bengaluru|${IN}|Hardware GCC|enterprise|workday|lenovo.com
Cisco India|Bengaluru|${IN}|Networking GCC|enterprise|workday|cisco.com
Juniper Networks India|Bengaluru|${IN}|Networking GCC|enterprise|workday|juniper.net
Arista India|Pune|${IN}|Networking GCC|enterprise|greenhouse|arista.com
Nokia India|Chennai|${IN}|Telecom GCC|enterprise|workday|nokia.com
Ericsson India|Gurugram|${IN}|Telecom GCC|enterprise|workday|ericsson.com
Cloudflare India|Bengaluru|${IN}|Cloud Infrastructure GCC|midsize|greenhouse|cloudflare.com
Bloomreach India|Bengaluru|${IN}|Commerce SaaS GCC|midsize|greenhouse|bloomreach.com
Walmart Global Tech India|Bengaluru|${IN}|Retail Tech GCC|enterprise|workday|walmart.com
Amazon India|Bengaluru|${IN}|E-commerce GCC|enterprise|custom|amazon.jobs
Microsoft India|Hyderabad|${IN}|Big Tech GCC|enterprise|workday|microsoft.com
Google India|Bengaluru|${IN}|Big Tech GCC|enterprise|workday|google.com
Meta India|Hyderabad|${IN}|Big Tech GCC|enterprise|workday|metacareers.com
Apple India|Hyderabad|${IN}|Big Tech GCC|enterprise|custom|apple.com
Netflix India|Mumbai|${IN}|Media GCC|enterprise|workday|netflix.com
Adobe India|Noida|${IN}|Software GCC|enterprise|workday|adobe.com
Intuit India|Bengaluru|${IN}|Fintech SaaS GCC|enterprise|workday|intuit.com
VMware India|Pune|${IN}|Cloud GCC|enterprise|workday|vmware.com
Red Hat India|Pune|${IN}|Open Source GCC|enterprise|workday|redhat.com
SAP Labs India|Bengaluru|${IN}|Enterprise Software GCC|enterprise|workday|sap.com
Oracle India|Hyderabad|${IN}|Enterprise Software GCC|enterprise|workday|oracle.com
Salesforce India|Hyderabad|${IN}|CRM GCC|enterprise|workday|salesforce.com
ServiceNow India|Hyderabad|${IN}|Enterprise SaaS GCC|enterprise|workday|servicenow.com
Atlassian India|Bengaluru|${IN}|Collaboration GCC|enterprise|greenhouse|atlassian.com
Snowflake India|Pune|${IN}|Data Platform GCC|enterprise|greenhouse|snowflake.com
Twilio India|Bengaluru|${IN}|CPaaS GCC|midsize|greenhouse|twilio.com
Uber India|Hyderabad|${IN}|Mobility GCC|enterprise|greenhouse|uber.com
Airbnb India|Gurugram|${IN}|Marketplace GCC|midsize|greenhouse|airbnb.com
LinkedIn India|Bengaluru|${IN}|Social Media GCC|midsize|workday|linkedin.com
Twitter India|Bengaluru|${IN}|Social Media GCC|midsize|custom|x.com
Stripe India|Bengaluru|${IN}|Fintech GCC|midsize|greenhouse|stripe.com
Coinbase India|Hyderabad|${IN}|Crypto GCC|midsize|greenhouse|coinbase.com
`;

const INDIA_ENTERPRISE_2 = `
LTIMindtree|Mumbai|${IN}|IT Services|enterprise|workday|ltimindtree.com
Mphasis|Bengaluru|${IN}|IT Services|enterprise|custom|mphasis.com
Persistent Systems|Pune|${IN}|IT Services|enterprise|lever|persistent.com
Coforge|Noida|${IN}|IT Services|enterprise|custom|coforge.com
Hexaware|Mumbai|${IN}|IT Services|enterprise|custom|hexaware.com
KPIT|Pune|${IN}|IT Services|enterprise|custom|kpit.com
Tata Elxsi|Bengaluru|${IN}|IT Services|enterprise|custom|tataelxsi.com
Sonata Software|Bengaluru|${IN}|IT Services|enterprise|custom|sonata-software.com
Zensar|Pune|${IN}|IT Services|enterprise|custom|zensar.com
Birlasoft|Pune|${IN}|IT Services|enterprise|custom|birlasoft.com
Newgen Software|New Delhi|${IN}|IT Services|enterprise|custom|newgensoft.com
Intellect Design|Chennai|${IN}|Fintech Software|enterprise|custom|intellectdesign.com
Aurionpro|Mumbai|${IN}|Fintech Software|enterprise|custom|aurionpro.com
Sasken|Bengaluru|${IN}|ER&D Services|enterprise|custom|sasken.com
eInfochips|Ahmedabad|${IN}|ER&D Services|enterprise|custom|einfochips.com
HCLTech|Noida|${IN}|IT Services|enterprise|workday|hcltech.com
Deloitte India|Hyderabad|${IN}|Consulting|enterprise|workday|deloitte.com
EY India|Kochi|${IN}|Consulting|enterprise|workday|ey.com
KPMG India|Gurugram|${IN}|Consulting|enterprise|workday|kpmg.com
PwC India|Kolkata|${IN}|Consulting|enterprise|workday|pwc.com
McKinsey India|Gurugram|${IN}|Consulting|enterprise|workday|mckinsey.com
BCG India|New Delhi|${IN}|Consulting|enterprise|workday|bcg.com
Bain India|New Delhi|${IN}|Consulting|enterprise|workday|bain.com
Accenture India|Bengaluru|${IN}|Consulting|enterprise|workday|accenture.com
Capgemini India|Mumbai|${IN}|Consulting|enterprise|workday|capgemini.com
Cognizant India|Chennai|${IN}|IT Services|enterprise|workday|cognizant.com
Wipro|Bengaluru|${IN}|IT Services|enterprise|workday|wipro.com
TCS India|Mumbai|${IN}|IT Services|enterprise|workday|tcs.com
Infosys|Bengaluru|${IN}|IT Services|enterprise|workday|infosys.com
Tech Mahindra|Pune|${IN}|IT Services|enterprise|workday|techmahindra.com
Genpact|Gurugram|${IN}|BPM|enterprise|workday|genpact.com
Concentrix|Gurugram|${IN}|BPM|enterprise|workday|concentrix.com
Teleperformance India|Gurugram|${IN}|BPM|enterprise|workday|teleperformance.com
TaskUs India|New Delhi|${IN}|BPM|enterprise|greenhouse|taskus.com
EXL Service|Gurugram|${IN}|Analytics BPM|enterprise|workday|exlservice.com
Teva Pharmaceuticals India|Mumbai|${IN}|Pharma GCC|enterprise|workday|tevapharm.com
Firstsource|Mumbai|${IN}|BPM|enterprise|workday|firstsource.com
WNS|Mumbai|${IN}|BPM|enterprise|workday|wns.com
Hinduja Global|Bengaluru|${IN}|BPM|enterprise|workday|hgs.cx
Reliance Jio|Mumbai|${IN}|Telecom|enterprise|workday|jio.com
Bharti Airtel|Gurugram|${IN}|Telecom|enterprise|workday|airtel.in
Tata Communications|Pune|${IN}|Telecom|enterprise|workday|tatacommunications.com
Tata Technologies|Pune|${IN}|ER&D Services|enterprise|workday|tatatechnologies.com
L&T Technology Services|Vadodara|${IN}|ER&D Services|enterprise|custom|ltts.com
Mahindra & Mahindra|Mumbai|${IN}|Automotive|enterprise|workday|mahindra.com
Tata Motors|Pune|${IN}|Automotive|enterprise|workday|tatamotors.com
Ashok Leyland|Chennai|${IN}|Automotive|enterprise|custom|ashokleyland.com
TVS Motor|Hosur|${IN}|Automotive|enterprise|custom|tvsmotor.com
Bajaj Auto|Pune|${IN}|Automotive|enterprise|custom|bajajauto.com
Hero MotoCorp|New Delhi|${IN}|Automotive|enterprise|custom|heromotocorp.com
Maruti Suzuki|Gurugram|${IN}|Automotive|enterprise|workday|marutisuzuki.com
Hyundai India|Chennai|${IN}|Automotive|enterprise|custom|hyundai.com
Ather Energy|Bengaluru|${IN}|EV|midsize|lever|atherenergy.com
Ultraviolette|Bengaluru|${IN}|EV|startup|custom|ultraviolette.com
Simple Energy|Bengaluru|${IN}|EV|startup|custom|simpleenergy.in
ChargeZone|Vadodara|${IN}|EV Infrastructure|startup|custom|chargezone.in
Statiq|Gurugram|${IN}|EV Infrastructure|startup|custom|statiq.energy
Log9 Materials|Bengaluru|${IN}|Battery Tech|startup|custom|log9materials.com
Exide Industries|Kolkata|${IN}|Battery|enterprise|custom|exideindustries.com
Amara Raja|Tirupati|${IN}|Battery|enterprise|custom|amararajabatteries.com
`;

const GLOBAL_REMOTE_2 = `
GitLab|Remote (Global)|${US}|DevOps|enterprise|greenhouse|gitlab.com
Automattic|Remote (Global)|${US}|Web Platform|midsize|custom|automattic.com
Buffer|Remote (Global)|${US}|Social Media SaaS|startup|lever|buffer.com
Zapier|Remote (Global)|${US}|Automation SaaS|midsize|greenhouse|zapier.com
Hotjar|Remote (Global)|${US}|Analytics SaaS|startup|greenhouse|hotjar.com
Basecamp|Remote (Global)|${US}|SaaS|startup|custom|basecamp.com
Doist|Remote (Global)|${US}|Productivity SaaS|startup|lever|doist.com
SafetyWing|Remote (Global)|${US}|Insurtech|startup|greenhouse|safetywing.com
Webflow|Remote (Global)|${US}|No-Code|midsize|greenhouse|webflow.com
Notion|San Francisco|${US}|Productivity SaaS|midsize|greenhouse|notion.so
Airtable|San Francisco|${US}|No-Code|midsize|greenhouse|airtable.com
Figma|San Francisco|${US}|Design SaaS|midsize|greenhouse|figma.com
Canva|Sydney|${US}|Design SaaS|midsize|greenhouse|canva.com
Miro|Amsterdam|${US}|Collaboration SaaS|midsize|greenhouse|miro.com
Linear|Remote (Global)|${US}|Developer Tools|startup|custom|linear.app
Vercel|Remote (Global)|${US}|Developer Tools|midsize|greenhouse|vercel.com
Netlify|Remote (Global)|${US}|Developer Tools|midsize|greenhouse|netlify.com
Supabase|Remote (Global)|${US}|Developer Tools|startup|greenhouse|supabase.com
PlanetScale|Remote (Global)|${US}|Database SaaS|startup|greenhouse|planetscale.com
Neon|Remote (Global)|${US}|Database SaaS|startup|greenhouse|neon.tech
Railway|Remote (Global)|${US}|Infrastructure SaaS|startup|greenhouse|railway.app
Render|San Francisco|${US}|Infrastructure SaaS|startup|greenhouse|render.com
Fly.io|Remote (Global)|${US}|Infrastructure SaaS|startup|greenhouse|fly.io
DigitalOcean|Remote (Global)|${US}|Cloud Infrastructure|enterprise|greenhouse|digitalocean.com
Cloudflare|Austin|${US}|Cloud Infrastructure|enterprise|greenhouse|cloudflare.com
Fastly|San Francisco|${US}|Cloud Infrastructure|midsize|greenhouse|fastly.com
Datadog|New York|${US}|Observability|enterprise|greenhouse|datadoghq.com
New Relic|Portland|${US}|Observability|midsize|greenhouse|newrelic.com
Grafana Labs|Remote (Global)|${US}|Observability|midsize|greenhouse|grafana.com
Elastic|Remote (Global)|${US}|Search SaaS|midsize|greenhouse|elastic.co
MongoDB|New York|${US}|Database|enterprise|greenhouse|mongodb.com
Redis|Remote (Global)|${US}|Database|midsize|greenhouse|redis.com
Cockroach Labs|New York|${US}|Database|midsize|greenhouse|cockroachlabs.com
Snowflake|Bellevue|${US}|Data Platform|enterprise|greenhouse|snowflake.com
Databricks|San Francisco|${US}|Data Platform|midsize|greenhouse|databricks.com
Confluent|Mountain View|${US}|Data Platform|midsize|greenhouse|confluent.io
dbt Labs|Remote (Global)|${US}|Data Tooling|midsize|greenhouse|dbtlabs.com
Fivetran|Oakland|${US}|Data Tooling|midsize|greenhouse|fivetran.com
Airbyte|Remote (Global)|${US}|Data Tooling|midsize|greenhouse|airbyte.com
Amplitude|San Francisco|${US}|Analytics SaaS|midsize|greenhouse|amplitude.com
Mixpanel|San Francisco|${US}|Analytics SaaS|midsize|greenhouse|mixpanel.com
PostHog|Remote (Global)|${US}|Analytics SaaS|startup|greenhouse|posthog.com
Calendly|Atlanta|${US}|Scheduling SaaS|midsize|greenhouse|calendly.com
Cal.com|Remote (Global)|${US}|Scheduling SaaS|startup|greenhouse|cal.com
Retool|San Francisco|${US}|Low-Code|midsize|greenhouse|retool.com
Coda|Mountain View|${US}|Productivity SaaS|midsize|greenhouse|coda.io
Dropbox|Remote (Global)|${US}|Cloud Storage|midsize|workday|dropbox.com
Box|Redwood City|${US}|Cloud Storage|midsize|workday|box.com
Twilio|Remote (Global)|${US}|CPaaS|enterprise|greenhouse|twilio.com
Stripe|Dublin|${US}|Fintech|enterprise|greenhouse|stripe.com
Adyen|Amsterdam|${US}|Fintech|enterprise|greenhouse|adyen.com
Checkout.com|London|${UK}|Fintech|midsize|greenhouse|checkout.com
Wise|London|${UK}|Fintech|midsize|greenhouse|wise.com
Revolut|London|${UK}|Fintech|midsize|greenhouse|revolut.com
Monzo|London|${UK}|Fintech|midsize|greenhouse|monzo.com
N26|Berlin|${DE}|Fintech|midsize|greenhouse|n26.com
Klarna|Stockholm|${US}|Fintech|enterprise|greenhouse|klarna.com
Airbnb|Remote (Global)|${US}|Marketplace|enterprise|greenhouse|airbnb.com
DoorDash|San Francisco|${US}|Food Delivery|enterprise|greenhouse|doordash.com
Instacart|San Francisco|${US}|Grocery Delivery|enterprise|greenhouse|instacart.com
Uber|San Francisco|${US}|Mobility|enterprise|greenhouse|uber.com
Lyft|San Francisco|${US}|Mobility|midsize|greenhouse|lyft.com
Bloomreach|Mountain View|${US}|Commerce SaaS|midsize|greenhouse|bloomreach.com
Spotify|Stockholm|${US}|Media Streaming|enterprise|workday|spotify.com
Netflix|Los Gatos|${US}|Media Streaming|enterprise|workday|netflix.com
Pinterest|San Francisco|${US}|Social Media|enterprise|workday|pinterest.com
Reddit|San Francisco|${US}|Social Media|midsize|greenhouse|reddit.com
Discord|San Francisco|${US}|Social Media|midsize|greenhouse|discord.com
Snap|Los Angeles|${US}|Social Media|midsize|greenhouse|snap.com
Unity|San Francisco|${US}|Gaming Engine|enterprise|workday|unity.com
Epic Games|Cary|${US}|Gaming|enterprise|workday|epicgames.com
Roblox|San Mateo|${US}|Gaming|enterprise|workday|roblox.com
Supercell|Helsinki|${US}|Gaming|midsize|custom|supercell.com
Riot Games|Los Angeles|${US}|Gaming|enterprise|workday|riotgames.com
Electronic Arts|Redwood City|${US}|Gaming|enterprise|workday|ea.com
Coinbase|Remote (Global)|${US}|Crypto|midsize|greenhouse|coinbase.com
Kraken|Remote (Global)|${US}|Crypto|midsize|greenhouse|kraken.com
Chainalysis|New York|${US}|Crypto Analytics|midsize|greenhouse|chainalysis.com
OpenAI|San Francisco|${US}|AI/ML|midsize|greenhouse|openai.com
Anthropic|San Francisco|${US}|AI/ML|midsize|greenhouse|anthropic.com
Cohere|Toronto|${US}|AI/ML|midsize|greenhouse|cohere.com
Hugging Face|Remote (Global)|${US}|AI/ML|midsize|greenhouse|huggingface.co
Scale AI|San Francisco|${US}|AI/ML|midsize|greenhouse|scale.com
Weights & Biases|San Francisco|${US}|AI/ML|startup|greenhouse|wandb.ai
Perplexity|San Francisco|${US}|AI/ML|startup|greenhouse|perplexity.ai
Mistral AI|Paris|${US}|AI/ML|startup|lever|mistral.ai
Celonis|Munich|${DE}|Process Mining|midsize|greenhouse|celonis.com
UiPath|New York|${US}|RPA|enterprise|workday|uipath.com
Automation Anywhere|San Jose|${US}|RPA|midsize|workday|automationanywhere.com
ServiceNow|Santa Clara|${US}|Enterprise SaaS|enterprise|workday|servicenow.com
Salesforce|San Francisco|${US}|CRM|enterprise|workday|salesforce.com
HubSpot|Cambridge|${US}|CRM|midsize|workday|hubspot.com
Zendesk|San Francisco|${US}|CRM|midsize|workday|zendesk.com
Intercom|San Francisco|${US}|CRM|midsize|greenhouse|intercom.com
Atlassian|Sydney|${US}|Collaboration|enterprise|greenhouse|atlassian.com
Monday.com|Tel Aviv|${US}|Project Management|midsize|greenhouse|monday.com
Asana|San Francisco|${US}|Project Management|midsize|greenhouse|asana.com
ClickUp|San Diego|${US}|Project Management|midsize|greenhouse|clickup.com
Smartsheet|Bellevue|${US}|Project Management|midsize|workday|smartsheet.com
Aha|Remote (Global)|${US}|Product Management|startup|greenhouse|aha.io
Productboard|Prague|${US}|Product Management|midsize|greenhouse|productboard.com
PagerDuty|Remote (Global)|${US}|Incident Management|midsize|greenhouse|pagerduty.com
HashiCorp|Remote (Global)|${US}|Infrastructure|midsize|greenhouse|hashicorp.com
GitHub|Remote (Global)|${US}|DevOps|enterprise|workday|github.com
CircleCI|Remote (Global)|${US}|DevOps|midsize|greenhouse|circleci.com
Snyk|Remote (Global)|${US}|Security SaaS|midsize|greenhouse|snyk.io
1Password|Remote (Global)|${US}|Security SaaS|midsize|greenhouse|1password.com
Tailscale|Remote (Global)|${US}|Networking SaaS|startup|greenhouse|tailscale.com
`;

function parseBlock(block) {
  return block
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const [name, city, country, industry, size, atsPortal, careersHost] = line.split('|').map((s) => s.trim());
      return {
        name,
        city,
        country,
        industry,
        size,
        atsPortal,
        careersUrl: `https://${careersHost}/careers`,
      };
    });
}

import { buildCompanySeedWave3 } from './companySeedWave3.mjs';

export function buildCompanySeedExpansion() {
  return [
    ...parseBlock(INDIA_STARTUPS_2),
    ...parseBlock(INDIA_GCC_2),
    ...parseBlock(INDIA_ENTERPRISE_2),
    ...parseBlock(GLOBAL_REMOTE_2),
    ...buildCompanySeedWave3(),
  ];
}
