/**
 * Company directory seed — real companies anchored in Bengaluru/India GCCs,
 * startups and enterprises plus global remote leaders.
 *
 * Dense tuple format: name|city|country|industry|size|atsPortal|careersHost
 * size bands: startup (<500), midsize (500-5k), enterprise (5k+)
 *
 * The dataset is deliberately extensible — rows are upserted by (name, city)
 * so operators can append additional seed files or CSV imports without dupes.
 */

const IN = 'India';
const US = 'United States';
const UK = 'United Kingdom';
const DE = 'Germany';
const SG = 'Singapore';
const AE = 'UAE';

// Bengaluru-anchored Indian startups & unicorns
const INDIA_STARTUPS = `
Razorpay|Bengaluru|${IN}|Fintech|midsize|greenhouse|razorpay.com
Swiggy|Bengaluru|${IN}|Food Delivery|enterprise|lever|swiggy.com
Flipkart|Bengaluru|${IN}|E-commerce|enterprise|workday|flipkart.com
PhonePe|Bengaluru|${IN}|Fintech|enterprise|greenhouse|phonepe.com
Cred|Bengaluru|${IN}|Fintech|midsize|lever|cred.club
Zepto|Mumbai|${IN}|Quick Commerce|midsize|lever|zepto.co
Postman|Bengaluru|${IN}|Developer Tools|midsize|greenhouse|postman.com
Zerodha|Bengaluru|${IN}|Fintech|midsize|custom|zerodha.com
Groww|Bengaluru|${IN}|Fintech|midsize|lever|groww.in
Meesho|Bengaluru|${IN}|E-commerce|midsize|lever|meesho.com
Udaan|Bengaluru|${IN}|B2B Commerce|midsize|lever|udaan.com
Slice|Bengaluru|${IN}|Fintech|startup|lever|sliceit.com
Jupiter|Mumbai|${IN}|Fintech|startup|lever|jupiter.money
Fi Money|Bengaluru|${IN}|Fintech|startup|lever|fi.money
Niyo|Bengaluru|${IN}|Fintech|startup|lever|goniyo.com
Open Financial|Bengaluru|${IN}|Fintech|startup|lever|bankopen.co
Zeta|Bengaluru|${IN}|Fintech|midsize|lever|zeta.tech
Rupeek|Bengaluru|${IN}|Fintech|startup|lever|rupeek.com
Khatabook|Bengaluru|${IN}|Fintech|startup|lever|khatabook.com
OkCredit|Bengaluru|${IN}|Fintech|startup|lever|okcredit.in
M2P Fintech|Chennai|${IN}|Fintech|midsize|custom|m2pfintech.com
Pine Labs|Noida|${IN}|Fintech|enterprise|workday|pinelabs.com
Paytm|Noida|${IN}|Fintech|enterprise|workday|paytm.com
PayU|Gurugram|${IN}|Fintech|midsize|greenhouse|payu.in
BillDesk|Mumbai|${IN}|Fintech|enterprise|custom|billdesk.com
InCred|Mumbai|${IN}|Fintech|midsize|custom|incred.com
Kissht|Mumbai|${IN}|Fintech|midsize|custom|kissht.com
MoneyTap|Bengaluru|${IN}|Fintech|startup|custom|moneytap.com
KreditBee|Bengaluru|${IN}|Fintech|midsize|lever|kreditbee.com
Navi|Bengaluru|${IN}|Fintech|midsize|lever|navi.com
Acko|Bengaluru|${IN}|Insurtech|midsize|lever|acko.com
Digit Insurance|Bengaluru|${IN}|Insurtech|midsize|lever|godigit.com
PolicyBazaar|Gurugram|${IN}|Insurtech|enterprise|workday|policybazaar.com
Ola Electric|Bengaluru|${IN}|EV Mobility|enterprise|workday|olaelectric.com
Ola Cabs|Bengaluru|${IN}|Mobility|enterprise|workday|olacabs.com
Rapido|Bengaluru|${IN}|Mobility|midsize|lever|rapido.bike
BluSmart|Gurugram|${IN}|EV Mobility|startup|custom|blu-smart.com
Bounce|Bengaluru|${IN}|Mobility|startup|lever|bounceshare.com
Yulu|Bengaluru|${IN}|Mobility|startup|custom|yulu.bike
BigBasket|Bengaluru|${IN}|Grocery Delivery|enterprise|workday|bigbasket.com
Blinkit|Gurugram|${IN}|Quick Commerce|enterprise|lever|blinkit.com
Dunzo|Bengaluru|${IN}|Quick Commerce|midsize|lever|dunzo.com
Zomato|Gurugram|${IN}|Food Delivery|enterprise|lever|zomato.com
Swiggy Instamart|Bengaluru|${IN}|Quick Commerce|enterprise|lever|swiggy.com
Licious|Bengaluru|${IN}|D2C Food|midsize|lever|licious.in
Country Delight|Gurugram|${IN}|D2C Food|midsize|lever|countrydelight.in
Milkymist|Bengaluru|${IN}|Food Tech|startup|custom|milkymist.com
Curefit|Bengaluru|${IN}|Health & Fitness|midsize|lever|curefit.com
HealthifyMe|Bengaluru|${IN}|Healthtech|midsize|lever|healthifyme.com
Practo|Bengaluru|${IN}|Healthtech|midsize|greenhouse|practo.com
PharmEasy|Mumbai|${IN}|Healthtech|midsize|lever|pharmeasy.in
Netmeds|Chennai|${IN}|Healthtech|midsize|custom|netmeds.com
Tata 1mg|Gurugram|${IN}|Healthtech|midsize|lever|1mg.com
MedPlus|Hyderabad|${IN}|Healthtech|enterprise|custom|medplusmart.com
Narayana Health|Bengaluru|${IN}|Healthcare|enterprise|custom|narayanahealth.org
Manipal Hospitals|Bengaluru|${IN}|Healthcare|enterprise|custom|manipalhospitals.com
Aster DM Healthcare|Kochi|${IN}|Healthcare|enterprise|custom|asterdmhealthcare.com
Byju's|Bengaluru|${IN}|Edtech|enterprise|workday|byjus.com
Unacademy|Bengaluru|${IN}|Edtech|midsize|lever|unacademy.com
upGrad|Mumbai|${IN}|Edtech|midsize|lever|upgrad.com
Vedantu|Bengaluru|${IN}|Edtech|midsize|lever|vedantu.com
Physics Wallah|Noida|${IN}|Edtech|midsize|custom|pw.live
Eruditus|Mumbai|${IN}|Edtech|midsize|lever|eruditus.com
Scaler|Bengaluru|${IN}|Edtech|startup|lever|scaler.com
Masai School|Bengaluru|${IN}|Edtech|startup|custom|masaischool.com
Teachmint|Bengaluru|${IN}|Edtech|startup|lever|teachmint.com
Freshworks|Chennai|${IN}|SaaS|enterprise|greenhouse|freshworks.com
Zoho|Chennai|${IN}|SaaS|enterprise|custom|zoho.com
Chargebee|Chennai|${IN}|SaaS|midsize|greenhouse|chargebee.com
Zentro|Bengaluru|${IN}|SaaS|startup|custom|zentro.io
BrowserStack|Mumbai|${IN}|Developer Tools|midsize|greenhouse|browserstack.com
Hasura|Bengaluru|${IN}|Developer Tools|startup|lever|hasura.io
Appsmith|Bengaluru|${IN}|Developer Tools|startup|greenhouse|appsmith.com
Tooljet|Bengaluru|${IN}|Developer Tools|startup|lever|tooljet.com
Signzy|Bengaluru|${IN}|Regtech|startup|custom|signzy.com
HyperVerge|Bengaluru|${IN}|AI/ML|startup|lever|hyperverge.co
Mad Street Den|Chennai|${IN}|AI/ML|startup|custom|madstreetden.com
Yellow.ai|Bengaluru|${IN}|Conversational AI|midsize|lever|yellow.ai
Observe.AI|Bengaluru|${IN}|Conversational AI|midsize|greenhouse|observe.ai
Skit.ai|Bengaluru|${IN}|Voice AI|startup|lever|skit.ai
Sarvam AI|Bengaluru|${IN}|AI/ML|startup|custom|sarvam.ai
Krutrim|Bengaluru|${IN}|AI/ML|startup|custom|krutrim.com
Eka Care|Bengaluru|${IN}|Healthtech AI|startup|lever|eka.care
Qure.ai|Mumbai|${IN}|Healthtech AI|startup|lever|qure.ai
SigTuple|Bengaluru|${IN}|Healthtech AI|startup|lever|sigtuple.com
Niramai|Bengaluru|${IN}|Healthtech AI|startup|custom|niramai.com
Locus.sh|Bengaluru|${IN}|Logistics SaaS|midsize|lever|locus.sh
Shiprocket|Gurugram|${IN}|Logistics SaaS|midsize|greenhouse|shiprocket.in
Delhivery|Gurugram|${IN}|Logistics|enterprise|workday|delhivery.com
Shadowfax|Bengaluru|${IN}|Logistics|midsize|lever|shadowfax.in
Xpressbees|Pune|${IN}|Logistics|midsize|custom|xpressbees.com
Ecom Express|Gurugram|${IN}|Logistics|enterprise|custom|ecomexpress.in
Porter|Bengaluru|${IN}|Logistics|midsize|lever|porter.in
BlackBuck|Bengaluru|${IN}|Logistics|midsize|lever|blackbuck.com
Cars24|Gurugram|${IN}|Auto Commerce|midsize|lever|cars24.com
Spinny|Gurugram|${IN}|Auto Commerce|midsize|lever|spinny.com
CarDekho|Gurugram|${IN}|Auto Commerce|midsize|custom|cardekho.com
BikeWale|Mumbai|${IN}|Auto Commerce|startup|custom|bikewale.com
Olx India|Gurugram|${IN}|Classifieds|midsize|workday|olx.in
Quikr|Mumbai|${IN}|Classifieds|midsize|custom|quikr.com
Housing.com|Mumbai|${IN}|Proptech|midsize|lever|housing.com
NoBroker|Bengaluru|${IN}|Proptech|midsize|lever|nobroker.in
Square Yards|Gurugram|${IN}|Proptech|midsize|custom|squareyards.com
Nestaway|Bengaluru|${IN}|Proptech|startup|custom|nestaway.com
Zeta Suites|Bengaluru|${IN}|Proptech|startup|custom|zetasuites.com
Urban Company|Gurugram|${IN}|Home Services|midsize|lever|urbancompany.com
Housejoy|Bengaluru|${IN}|Home Services|startup|custom|housejoy.in
Nykaa|Mumbai|${IN}|Beauty E-commerce|enterprise|workday|nykaa.com
Purplle|Mumbai|${IN}|Beauty E-commerce|midsize|lever|purplle.com
Mamaearth|Gurugram|${IN}|D2C Beauty|midsize|lever|mamaearth.com
Sugar Cosmetics|Mumbai|${IN}|D2C Beauty|startup|custom|sugarcosmetics.com
boAt|Mumbai|${IN}|Consumer Electronics|midsize|custom|boat-lifestyle.com
Noise|Gurugram|${IN}|Consumer Electronics|midsize|custom|nexxbase.com
Fire-Boltt|Mumbai|${IN}|Consumer Electronics|startup|custom|fireboltt.com
Lenskart|Gurugram|${IN}|Eyewear Retail|enterprise|lever|lenskart.com
Titan Company|Bengaluru|${IN}|Retail|enterprise|workday|titancompany.in
Trent (Westside)|Mumbai|${IN}|Retail|enterprise|custom|trentlimited.com
Vedant Fashions|Kolkata|${IN}|Retail|midsize|custom|vedantfashions.com
FirstCry|Pune|${IN}|E-commerce|enterprise|workday|firstcry.com
Snapdeal|Gurugram|${IN}|E-commerce|midsize|custom|snapdeal.com
Myntra|Bengaluru|${IN}|Fashion E-commerce|enterprise|workday|myntra.com
Ajio|Mumbai|${IN}|Fashion E-commerce|enterprise|custom|ajio.com
Moglix|Noida|${IN}|B2B Commerce|midsize|lever|moglix.com
Infra.Market|Mumbai|${IN}|Construction Commerce|midsize|lever|infra.market
OfBusiness|Gurugram|${IN}|B2B Commerce|midsize|custom|ofbusiness.com
Zetwerk|Bengaluru|${IN}|Manufacturing Commerce|midsize|lever|zetwerk.com
MoneyView|Bengaluru|${IN}|Fintech|midsize|lever|moneyview.in
True Credits|Hyderabad|${IN}|Fintech|startup|custom|truecredits.in
Kreditzy|Bengaluru|${IN}|Fintech|startup|custom|kreditzy.com
Jar|Bengaluru|${IN}|Fintech|startup|lever|jar.app
Scripbox|Bengaluru|${IN}|Wealthtech|startup|custom|scripbox.com
Kuvera|Bengaluru|${IN}|Wealthtech|startup|custom|kuvera.in
ET Money|Gurugram|${IN}|Wealthtech|startup|lever|etmoney.com
smallcase|Bengaluru|${IN}|Wealthtech|startup|lever|smallcase.com
Indmoney|Bengaluru|${IN}|Wealthtech|startup|lever|indmoney.com
WintWealth|Mumbai|${IN}|Wealthtech|startup|custom|wintwealth.com
Stable Money|Bengaluru|${IN}|Wealthtech|startup|custom|stablemoney.in
Dhan|Mumbai|${IN}|Brokerage|startup|lever|dhan.co
Angel One|Mumbai|${IN}|Brokerage|enterprise|workday|angelone.in
Upstox|Mumbai|${IN}|Brokerage|midsize|lever|upstox.com
5paisa|Mumbai|${IN}|Brokerage|midsize|custom|5paisa.com
HDFC Securities|Mumbai|${IN}|Brokerage|enterprise|workday|hdfcsec.com
ICICI Securities|Mumbai|${IN}|Brokerage|enterprise|workday|icicisecurities.com
Kotak Securities|Mumbai|${IN}|Brokerage|enterprise|workday|kotaksecurities.com
Motilal Oswal|Mumbai|${IN}|Brokerage|enterprise|custom|motilaloswal.com
Sharekhan|Mumbai|${IN}|Brokerage|midsize|custom|sharekhan.com
Inshorts|Noida|${IN}|Media|startup|custom|inshorts.com
Dailyhunt|Bengaluru|${IN}|Media|midsize|lever|dailyhunt.in
ShareChat|Bengaluru|${IN}|Social Media|midsize|lever|sharechat.com
Koo|Bengaluru|${IN}|Social Media|startup|custom|kooapp.com
Josh (VerSe)|Bengaluru|${IN}|Social Media|midsize|custom|verse.in
Pratilipi|Bengaluru|${IN}|Content Platform|startup|lever|pratilipi.com
Pocket FM|Bengaluru|${IN}|Audio Content|midsize|lever|pocketfm.com
Kuku FM|Mumbai|${IN}|Audio Content|startup|lever|kukufm.com
Hotstar (Jio)|Mumbai|${IN}|Streaming|enterprise|workday|hotstar.com
Zee Entertainment|Mumbai|${IN}|Media|enterprise|workday|zee.com
Sun TV Network|Chennai|${IN}|Media|enterprise|custom|suntv.in
Dream11|Mumbai|${IN}|Gaming/Fantasy|midsize|lever|dream11.com
Mobile Premier League|Bengaluru|${IN}|Gaming|midsize|lever|mpl.live
Games24x7|Mumbai|${IN}|Gaming|midsize|lever|games24x7.com
Winzo|Delhi NCR|${IN}|Gaming|startup|lever|winzo.com
Zupee|Gurugram|${IN}|Gaming|startup|lever|zupee.in
Nazara Technologies|Mumbai|${IN}|Gaming|midsize|custom|nazara.com
Moonfrog Labs|Bengaluru|${IN}|Gaming|startup|custom|moonfroglabs.com
Hitwicket|Hyderabad|${IN}|Gaming|startup|custom|hitwicket.com
SuperGaming|Pune|${IN}|Gaming|startup|custom|supergaming.com
InVideo|Mumbai|${IN}|Video SaaS|startup|lever|invideo.io
Veed (India ops)|Chennai|${IN}|Video SaaS|startup|custom|veed.io
Wingify|Noida|${IN}|SaaS|startup|custom|wingify.com
WebEngage|Mumbai|${IN}|Martech SaaS|midsize|lever|webengage.com
CleverTap|Mumbai|${IN}|Martech SaaS|midsize|lever|clevertap.com
MoEngage|Bengaluru|${IN}|Martech SaaS|midsize|greenhouse|moengage.com
Netcore Cloud|Mumbai|${IN}|Martech SaaS|midsize|custom|netcorecloud.com
Exotel|Bengaluru|${IN}|CPaaS|midsize|lever|exotel.com
Knowlarity|Gurugram|${IN}|CPaaS|midsize|custom|knowlarity.com
Plivo|Bengaluru|${IN}|CPaaS|midsize|lever|plivo.com
Gupshup|Mumbai|${IN}|CPaaS|midsize|lever|gupshup.io
Haptik (Jio)|Mumbai|${IN}|Conversational AI|midsize|workday|haptik.ai
Verloop.io|Bengaluru|${IN}|Conversational AI|startup|lever|verloop.io
LimeChat|Bengaluru|${IN}|Conversational AI|startup|custom|limechat.ai
Gamer Arena|Bengaluru|${IN}|Gaming|startup|custom|gamerarena.in
Mudrex|Bengaluru|${IN}|Crypto|startup|lever|mudrex.com
CoinDCX|Mumbai|${IN}|Crypto|midsize|lever|coindcx.com
CoinSwitch|Bengaluru|${IN}|Crypto|midsize|lever|coinswitch.co
WazirX|Mumbai|${IN}|Crypto|midsize|custom|wazirx.com
Bitbns|Bengaluru|${IN}|Crypto|startup|custom|bitbns.com
Unocoin|Bengaluru|${IN}|Crypto|startup|custom|unocoin.com
ZebPay|Singapore ops|${SG}|Crypto|midsize|custom|zebpay.com
Sorare India|Bengaluru|${IN}|Web3|startup|custom|sorare.com
Polygon Technology|Remote (India)|${IN}|Web3|midsize|lever|polygon.technology
Push Protocol|Bengaluru|${IN}|Web3|startup|custom|push.org
Luganodes|Hyderabad|${IN}|Web3 Infra|startup|custom|luganodes.com
Dhruva Space|Hyderabad|${IN}|Spacetech|startup|custom|dhruvaspace.com
Pixxel|Bengaluru|${IN}|Spacetech|startup|lever|pixxel.space
Skyroot Aerospace|Hyderabad|${IN}|Spacetech|startup|custom|skyroot.in
Agnikul Cosmos|Chennai|${IN}|Spacetech|startup|custom|agnikul.in
Digantara|Bengaluru|${IN}|Spacetech|startup|custom|digantara.co.in
Bellatrix Aerospace|Bengaluru|${IN}|Spacetech|startup|custom|bellatrix.in
Newspace Research|Bengaluru|${IN}|Spacetech|startup|custom|newspace.co.in
GalaxEye|Chennai|${IN}|Spacetech|startup|custom|galaxeye.space
ideaForge|Mumbai|${IN}|Drone Tech|midsize|custom|ideaforge.in
Garuda Aerospace|Chennai|${IN}|Drone Tech|startup|custom|garudaaerospace.com
Terra Drone India|Hyderabad|${IN}|Drone Tech|startup|custom|terradrone.co.in
Ather Energy|Bengaluru|${IN}|EV Manufacturing|midsize|lever|atherenergy.com
Ultraviolette|Bengaluru|${IN}|EV Manufacturing|startup|custom|ultraviolette.com
Tork Motors|Pune|${IN}|EV Manufacturing|startup|custom|torkmotors.com
Euler Motors|Delhi NCR|${IN}|EV Manufacturing|startup|custom|eulermotors.com
Altigreen|Bengaluru|${IN}|EV Manufacturing|startup|custom|altigreen.com
Exide Energy|Bengaluru|${IN}|Energy Storage|enterprise|custom|exideindustries.com
Log9 Materials|Bengaluru|${IN}|Energy Storage|startup|custom|log9materials.com
Ossus Biorenewables|Bengaluru|${IN}|CleanTech|startup|custom|ossusbio.com
ReNew Power|Gurugram|${IN}|Renewable Energy|enterprise|workday|renewpower.in
Avaada Energy|Mumbai|${IN}|Renewable Energy|midsize|custom|avaada.com
Hero Future Energies|Delhi NCR|${IN}|Renewable Energy|midsize|custom|herofutureenergies.com
Adani Green Energy|Ahmedabad|${IN}|Renewable Energy|enterprise|workday|adanigreenenergy.com
Tata Power|Mumbai|${IN}|Energy|enterprise|workday|tatapower.com
JSW Energy|Mumbai|${IN}|Energy|enterprise|custom|jsw.in
`;

// India GCCs / global capability centers of multinational enterprises
const INDIA_GCC = `
Microsoft India GCC|Bengaluru|${IN}|Enterprise Software GCC|enterprise|custom|careers.microsoft.com
Google India|Bengaluru|${IN}|Internet GCC|enterprise|custom|careers.google.com
Amazon India|Bengaluru|${IN}|E-commerce/Cloud GCC|enterprise|custom|amazon.jobs
Atlassian India|Bengaluru|${IN}|SaaS GCC|enterprise|greenhouse|atlassian.com
Goldman Sachs India|Bengaluru|${IN}|Banking GCC|enterprise|workday|goldmansachs.com
JPMorgan Chase India|Mumbai|${IN}|Banking GCC|enterprise|workday|jpmorganchase.com
Wells Fargo India|Hyderabad|${IN}|Banking GCC|enterprise|workday|wellsfargo.com
Morgan Stanley India|Mumbai|${IN}|Banking GCC|enterprise|workday|morganstanley.com
Deutsche Bank India|Pune|${IN}|Banking GCC|enterprise|workday|db.com
Barclays India|Pune|${IN}|Banking GCC|enterprise|workday|barclays.com
HSBC India|Pune|${IN}|Banking GCC|enterprise|workday|hsbc.com
Standard Chartered India|Chennai|${IN}|Banking GCC|enterprise|workday|sc.com
Citibank India|Mumbai|${IN}|Banking GCC|enterprise|workday|citigroup.com
American Express India|Gurugram|${IN}|Financial Services GCC|enterprise|workday|americanexpress.com
Mastercard India|Pune|${IN}|Payments GCC|enterprise|workday|mastercard.com
Visa India|Bengaluru|${IN}|Payments GCC|enterprise|workday|visa.com
PayPal India|Chennai|${IN}|Payments GCC|enterprise|custom|paypal.com
Stripe India|Bengaluru|${IN}|Payments GCC|enterprise|greenhouse|stripe.com
Walmart Global Tech India|Bengaluru|${IN}|Retail Tech GCC|enterprise|workday|careers.walmart.com
Target India|Bengaluru|${IN}|Retail Tech GCC|enterprise|workday|target.com
Lowe's India|Bengaluru|${IN}|Retail Tech GCC|enterprise|workday|lowes.com
Tesco Bengaluru|Bengaluru|${IN}|Retail Tech GCC|enterprise|workday|tesco.com
IKEA India (Digital)|Bengaluru|${IN}|Retail GCC|enterprise|workday|ikea.com
Nike India GCC|Bengaluru|${IN}|Retail GCC|enterprise|workday|nike.com
Adidas India|Gurugram|${IN}|Retail GCC|enterprise|workday|adidas.com
Uber India Tech|Bengaluru|${IN}|Mobility GCC|enterprise|greenhouse|uber.com
Lyft India|Remote (India)|${IN}|Mobility GCC|enterprise|custom|lyft.com
Airbnb India|Remote (India)|${IN}|Travel GCC|enterprise|greenhouse|airbnb.com
Booking.com India|Bengaluru|${IN}|Travel GCC|enterprise|workday|booking.com
Expedia India|Gurugram|${IN}|Travel GCC|enterprise|workday|expedia.com
MakeMyTrip|Gurugram|${IN}|Travel|enterprise|workday|makemytrip.com
Cleartrip|Mumbai|${IN}|Travel|midsize|custom|cleartrip.com
Yatra|Gurugram|${IN}|Travel|midsize|custom|yatra.com
Adobe India|Noida|${IN}|Creative Software GCC|enterprise|workday|adobe.com
Salesforce India|Hyderabad|${IN}|CRM SaaS GCC|enterprise|workday|salesforce.com
Oracle India|Hyderabad|${IN}|Enterprise Software GCC|enterprise|taleo|oracle.com
SAP Labs India|Bengaluru|${IN}|Enterprise Software GCC|enterprise|workday|sap.com
IBM India|Bengaluru|${IN}|Enterprise Software GCC|enterprise|workday|ibm.com
Cisco India|Bengaluru|${IN}|Networking GCC|enterprise|workday|cisco.com
VMware (Broadcom) India|Pune|${IN}|Cloud Infra GCC|enterprise|workday|broadcom.com
Intuit India|Bengaluru|${IN}|Fintech SaaS GCC|enterprise|workday|intuit.com
ServiceNow India|Hyderabad|${IN}|SaaS GCC|enterprise|custom|servicenow.com
Workday India|Chennai|${IN}|SaaS GCC|enterprise|workday|workday.com
Snowflake India|Pune|${IN}|Data Cloud GCC|enterprise|greenhouse|snowflake.com
Databricks India|Bengaluru|${IN}|Data/AI GCC|enterprise|greenhouse|databricks.com
MongoDB India|Gurugram|${IN}|Database GCC|enterprise|greenhouse|mongodb.com
Confluent India|Bengaluru|${IN}|Data Streaming GCC|enterprise|greenhouse|confluent.io
Elastic India|Remote (India)|${IN}|Search/Analytics GCC|enterprise|greenhouse|elastic.co
GitLab India|Remote (India)|${IN}|DevOps GCC|enterprise|greenhouse|gitlab.com
HashiCorp India|Remote (India)|${IN}|Infra GCC|enterprise|greenhouse|hashicorp.com
Twilio India|Remote (India)|${IN}|CPaaS GCC|enterprise|greenhouse|twilio.com
Okta India|Bengaluru|${IN}|Identity GCC|enterprise|workday|okta.com
CrowdStrike India|Pune|${IN}|Cybersecurity GCC|enterprise|greenhouse|crowdstrike.com
Palo Alto Networks India|Bengaluru|${IN}|Cybersecurity GCC|enterprise|workday|paloaltonetworks.com
Zscaler India|Chandigarh|${IN}|Cybersecurity GCC|enterprise|workday|zscaler.com
Fortinet India|Bengaluru|${IN}|Cybersecurity GCC|enterprise|workday|fortinet.com
McAfee India|Bengaluru|${IN}|Cybersecurity GCC|enterprise|workday|mcafee.com
NortonLifeLock India|Pune|${IN}|Cybersecurity GCC|enterprise|workday|nortonlifelock.com
Qualys India|Pune|${IN}|Cybersecurity GCC|enterprise|workday|qualys.com
Tenable India|Mumbai|${IN}|Cybersecurity GCC|enterprise|workday|tenable.com
Micro Focus (OpenText) India|Bengaluru|${IN}|Software GCC|enterprise|workday|opentext.com
Nutanix India|Bengaluru|${IN}|Cloud Infra GCC|enterprise|workday|nutanix.com
Pure Storage India|Bengaluru|${IN}|Storage GCC|enterprise|workday|purestorage.com
NetApp India|Bengaluru|${IN}|Storage GCC|enterprise|workday|netapp.com
Dell Technologies India|Bengaluru|${IN}|Hardware GCC|enterprise|workday|dell.com
HP Inc India|Bengaluru|${IN}|Hardware GCC|enterprise|workday|hp.com
Lenovo India|Bengaluru|${IN}|Hardware GCC|enterprise|workday|lenovo.com
Intel India|Bengaluru|${IN}|Semiconductor GCC|enterprise|workday|intel.com
AMD India|Hyderabad|${IN}|Semiconductor GCC|enterprise|workday|amd.com
NVIDIA India|Pune|${IN}|Semiconductor/AI GCC|enterprise|workday|nvidia.com
Qualcomm India|Hyderabad|${IN}|Semiconductor GCC|enterprise|workday|qualcomm.com
Texas Instruments India|Bengaluru|${IN}|Semiconductor GCC|enterprise|workday|ti.com
Micron India|Hyderabad|${IN}|Semiconductor GCC|enterprise|workday|micron.com
ARM India|Bengaluru|${IN}|Semiconductor GCC|enterprise|workday|arm.com
Broadcom India|Bengaluru|${IN}|Semiconductor GCC|enterprise|workday|broadcom.com
MediaTek India|Noida|${IN}|Semiconductor GCC|enterprise|workday|mediatek.com
Samsung R&D India|Bengaluru|${IN}|Electronics GCC|enterprise|custom|research.samsung.com
LG Soft India|Bengaluru|${IN}|Electronics GCC|enterprise|custom|lgsindia.com
Sony India Software|Bengaluru|${IN}|Electronics GCC|enterprise|workday|sony.com
Bosch India|Bengaluru|${IN}|Engineering GCC|enterprise|custom|bosch.com
Siemens Technology India|Bengaluru|${IN}|Engineering GCC|enterprise|workday|siemens.com
ABB India|Bengaluru|${IN}|Engineering GCC|enterprise|workday|abb.com
GE Aerospace India|Bengaluru|${IN}|Aerospace GCC|enterprise|workday|geaerospace.com
GE HealthCare India|Bengaluru|${IN}|Medtech GCC|enterprise|workday|gehealthcare.com
Honeywell India|Bengaluru|${IN}|Industrial GCC|enterprise|workday|honeywell.com
Schneider Electric India|Bengaluru|${IN}|Energy/Industrial GCC|enterprise|workday|se.com
Emerson India|Pune|${IN}|Industrial GCC|enterprise|workday|emerson.com
Rockwell Automation India|Gurugram|${IN}|Industrial GCC|enterprise|workday|rockwellautomation.com
Rolls-Royce India|Bengaluru|${IN}|Aerospace GCC|enterprise|workday|rolls-royce.com
Airbus India|Bengaluru|${IN}|Aerospace GCC|enterprise|workday|airbus.com
Boeing India|Bengaluru|${IN}|Aerospace GCC|enterprise|workday|boeing.com
Lockheed Martin India|Hyderabad|${IN}|Defense GCC|enterprise|workday|lockheedmartin.com
Thales India|Bengaluru|${IN}|Defense/Transport GCC|enterprise|workday|thalesgroup.com
Safran India|Hyderabad|${IN}|Aerospace GCC|enterprise|workday|safran-group.com
Caterpillar India|Chennai|${IN}|Machinery GCC|enterprise|workday|caterpillar.com
Cummins India|Pune|${IN}|Machinery GCC|enterprise|workday|cummins.com
John Deere India|Pune|${IN}|Agriculture Machinery GCC|enterprise|workday|deere.com
Shell India|Bengaluru|${IN}|Energy GCC|enterprise|workday|shell.com
BP India|Mumbai|${IN}|Energy GCC|enterprise|workday|bp.com
ExxonMobil India|Bengaluru|${IN}|Energy GCC|enterprise|workday|exxonmobil.com
Chevron India|Bengaluru|${IN}|Energy GCC|enterprise|workday|chevron.com
Schlumberger India|Pune|${IN}|Energy Services GCC|enterprise|workday|slb.com
Halliburton India|Pune|${IN}|Energy Services GCC|enterprise|workday|halliburton.com
Sanofi India|Hyderabad|${IN}|Pharma GCC|enterprise|workday|sanofi.com
Novartis India|Hyderabad|${IN}|Pharma GCC|enterprise|workday|novartis.com
Pfizer India|Chennai|${IN}|Pharma GCC|enterprise|workday|pfizer.com
GSK India|Bengaluru|${IN}|Pharma GCC|enterprise|workday|gsk.com
AstraZeneca India|Chennai|${IN}|Pharma GCC|enterprise|workday|astrazeneca.com
Eli Lilly India|Bengaluru|${IN}|Pharma GCC|enterprise|workday|lilly.com
Novo Nordisk India|Bengaluru|${IN}|Pharma GCC|enterprise|workday|novonordisk.com
Merck India|Bengaluru|${IN}|Pharma GCC|enterprise|workday|merckgroup.com
Bayer India|Mumbai|${IN}|Pharma GCC|enterprise|workday|bayer.com
Bristol Myers Squibb India|Mumbai|${IN}|Pharma GCC|enterprise|workday|bms.com
Abbott India|Mumbai|${IN}|Pharma GCC|enterprise|workday|abbott.com
Medtronic India|Hyderabad|${IN}|Medtech GCC|enterprise|workday|medtronic.com
Stryker India|Gurugram|${IN}|Medtech GCC|enterprise|workday|stryker.com
Philips India|Pune|${IN}|Medtech/Health GCC|enterprise|workday|philips.com
Siemens Healthineers India|Bengaluru|${IN}|Medtech GCC|enterprise|workday|siemens-healthineers.com
Cerner (Oracle Health) India|Bengaluru|${IN}|Healthtech GCC|enterprise|taleo|oracle.com
Optum (UnitedHealth) India|Gurugram|${IN}|Healthtech GCC|enterprise|workday|optum.com
Cigna (Evernorth) India|Hyderabad|${IN}|Health Insurance GCC|enterprise|workday|thecignagroup.com
Elevance Health India|Bengaluru|${IN}|Health Insurance GCC|enterprise|workday|elevancehealth.com
FedEx India|Hyderabad|${IN}|Logistics GCC|enterprise|workday|fedex.com
DHL India|Mumbai|${IN}|Logistics GCC|enterprise|workday|dhl.com
UPS India|Chennai|${IN}|Logistics GCC|enterprise|workday|ups.com
Maersk India|Pune|${IN}|Shipping GCC|enterprise|workday|maersk.com
DB Schenker India|Chennai|${IN}|Logistics GCC|enterprise|workday|dbschenker.com
Amadeus India|Bengaluru|${IN}|Travel Tech GCC|enterprise|workday|amadeus.com
Sabre India|Bengaluru|${IN}|Travel Tech GCC|enterprise|workday|sabre.com
HERE Technologies India|Mumbai|${IN}|Location Tech GCC|enterprise|workday|here.com
TomTom India|Pune|${IN}|Location Tech GCC|enterprise|workday|tomtom.com
Trimble India|Chennai|${IN}|Industrial Tech GCC|enterprise|workday|trimble.com
Hexagon India|Hyderabad|${IN}|Industrial Tech GCC|enterprise|workday|hexagon.com
Cadence India|Noida|${IN}|EDA GCC|enterprise|workday|cadence.com
Synopsys India|Hyderabad|${IN}|EDA GCC|enterprise|workday|synopsys.com
Ansys India|Pune|${IN}|Simulation GCC|enterprise|workday|ansys.com
Autodesk India|Pune|${IN}|Design Software GCC|enterprise|workday|autodesk.com
PTC India|Pune|${IN}|Industrial Software GCC|enterprise|workday|ptc.com
MathWorks India|Hyderabad|${IN}|Engineering Software GCC|enterprise|workday|mathworks.com
Veritas India|Pune|${IN}|Storage Software GCC|enterprise|workday|veritas.com
Teradata India|Hyderabad|${IN}|Data Analytics GCC|enterprise|workday|teradata.com
Informatica India|Bengaluru|${IN}|Data Management GCC|enterprise|workday|informatica.com
Qlik India|Pune|${IN}|Analytics GCC|enterprise|custom|qlik.com
Tableau (Salesforce) India|Hyderabad|${IN}|Analytics GCC|enterprise|workday|salesforce.com
ThoughtSpot India|Hyderabad|${IN}|Analytics GCC|enterprise|greenhouse|thoughtspot.com
Alteryx India|Bengaluru|${IN}|Analytics GCC|enterprise|workday|alteryx.com
UiPath India|Bengaluru|${IN}|RPA GCC|enterprise|greenhouse|uipath.com
Automation Anywhere India|Vadodara|${IN}|RPA GCC|enterprise|workday|automationanywhere.com
Pegasystems India|Hyderabad|${IN}|BPM GCC|enterprise|workday|pega.com
Appian India|Chennai|${IN}|BPM GCC|enterprise|greenhouse|appian.com
Freshdesk (Freshworks) GCC|Chennai|${IN}|SaaS GCC|enterprise|greenhouse|freshworks.com
Zendesk India|Pune|${IN}|Support SaaS GCC|enterprise|greenhouse|zendesk.com
Zoho Corp GCC|Chennai|${IN}|SaaS GCC|enterprise|custom|zoho.com
HubSpot India|Remote (India)|${IN}|CRM SaaS GCC|enterprise|greenhouse|hubspot.com
Kissflow India|Chennai|${IN}|Low-code SaaS|midsize|lever|kissflow.com
Facilio Chennai|Chennai|${IN}|Proptech SaaS|midsize|lever|facilio.com
`;

// India IT services & engineering majors
const INDIA_IT = `
Tata Consultancy Services|Mumbai|${IN}|IT Services|enterprise|custom|tcs.com
Infosys|Bengaluru|${IN}|IT Services|enterprise|workday|infosys.com
Wipro|Bengaluru|${IN}|IT Services|enterprise|workday|wipro.com
HCLTech|Noida|${IN}|IT Services|enterprise|workday|hcltech.com
Tech Mahindra|Pune|${IN}|IT Services|enterprise|workday|techmahindra.com
LTIMindtree|Mumbai|${IN}|IT Services|enterprise|workday|ltimindtree.com
Mphasis|Bengaluru|${IN}|IT Services|enterprise|workday|mphasis.com
Persistent Systems|Pune|${IN}|IT Services|enterprise|lever|persistent.com
Coforge|Noida|${IN}|IT Services|enterprise|workday|coforge.com
Hexaware Technologies|Mumbai|${IN}|IT Services|enterprise|workday|hexaware.com
Zensar Technologies|Pune|${IN}|IT Services|enterprise|workday|zensar.com
Birlasoft|Pune|${IN}|IT Services|enterprise|workday|birlasoft.com
Sonata Software|Bengaluru|${IN}|IT Services|enterprise|workday|sonata-software.com
KPIT Technologies|Pune|${IN}|Automotive Software|enterprise|workday|kpit.com
Tata Elxsi|Bengaluru|${IN}|Design/Engineering|enterprise|custom|tataelxsi.com
Cyient|Hyderabad|${IN}|Engineering Services|enterprise|workday|cyient.com
L&T Technology Services|Vadodara|${IN}|Engineering Services|enterprise|workday|ltts.com
Happiest Minds|Bengaluru|${IN}|IT Services|midsize|custom|happiestminds.com
Mindtree Bengaluru|Bengaluru|${IN}|IT Services|enterprise|workday|ltimindtree.com
Quess Corp|Bengaluru|${IN}|Staffing|enterprise|custom|quesscorp.com
TeamLease Services|Bengaluru|${IN}|Staffing|enterprise|custom|teamlease.com
Randstad India|Mumbai|${IN}|Staffing|enterprise|workday|randstad.in
Adecco India|Bengaluru|${IN}|Staffing|enterprise|custom|adecco.co.in
`;

// Global remote-first & international companies
const GLOBAL_REMOTE = `
GitLab|Remote (Global)|${US}|DevOps|enterprise|greenhouse|gitlab.com
Automattic|Remote (Global)|${US}|Web Platform|midsize|custom|automattic.com
Zapier|Remote (Global)|${US}|Automation SaaS|midsize|greenhouse|zapier.com
Buffer|Remote (Global)|${US}|Social SaaS|startup|custom|buffer.com
Doist|Remote (Global)|${US}|Productivity SaaS|startup|custom|doist.com
GitHub|Remote (Global)|${US}|DevOps|enterprise|greenhouse|github.com
Shopify|Remote (Global)|${US}|E-commerce SaaS|enterprise|greenhouse|shopify.com
Coinbase|Remote (Global)|${US}|Crypto|enterprise|greenhouse|coinbase.com
Stripe|San Francisco|${US}|Payments|enterprise|greenhouse|stripe.com
Airbnb|San Francisco|${US}|Travel|enterprise|greenhouse|airbnb.com
Uber|San Francisco|${US}|Mobility|enterprise|greenhouse|uber.com
Lyft|San Francisco|${US}|Mobility|enterprise|lever|lyft.com
DoorDash|San Francisco|${US}|Food Delivery|enterprise|greenhouse|doordash.com
Netflix|Los Gatos|${US}|Streaming|enterprise|custom|netflix.com
Meta|Menlo Park|${US}|Social Media|enterprise|custom|metacareers.com
Google|Mountain View|${US}|Internet|enterprise|custom|careers.google.com
Apple|Cupertino|${US}|Consumer Electronics|enterprise|custom|apple.com
Microsoft|Redmond|${US}|Enterprise Software|enterprise|custom|careers.microsoft.com
Amazon|Seattle|${US}|E-commerce/Cloud|enterprise|custom|amazon.jobs
NVIDIA|Santa Clara|${US}|Semiconductor/AI|enterprise|workday|nvidia.com
OpenAI|San Francisco|${US}|AI Research|midsize|greenhouse|openai.com
Anthropic|San Francisco|${US}|AI Research|midsize|greenhouse|anthropic.com
Scale AI|San Francisco|${US}|AI Data|midsize|greenhouse|scale.com
Databricks|San Francisco|${US}|Data/AI|enterprise|greenhouse|databricks.com
Snowflake|San Mateo|${US}|Data Cloud|enterprise|greenhouse|snowflake.com
Palantir|Denver|${US}|Data Analytics|enterprise|greenhouse|palantir.com
CrowdStrike|Austin|${US}|Cybersecurity|enterprise|greenhouse|crowdstrike.com
Datadog|New York|${US}|Observability|enterprise|greenhouse|datadoghq.com
MongoDB|New York|${US}|Database|enterprise|greenhouse|mongodb.com
Confluent|Mountain View|${US}|Data Streaming|enterprise|greenhouse|confluent.io
HashiCorp|San Francisco|${US}|Infrastructure|enterprise|greenhouse|hashicorp.com
Cloudflare|San Francisco|${US}|CDN/Security|enterprise|greenhouse|cloudflare.com
Figma|San Francisco|${US}|Design Tools|enterprise|greenhouse|figma.com
Canva|Sydney|${US}|Design Tools|enterprise|lever|canva.com
Notion|San Francisco|${US}|Productivity SaaS|midsize|greenhouse|notion.so
Linear|Remote (Global)|${US}|Dev Tools|startup|greenhouse|linear.app
Vercel|Remote (Global)|${US}|Dev Platform|startup|greenhouse|vercel.com
Supabase|Remote (Global)|${SG}|Dev Platform|startup|greenhouse|supabase.com
Railway|Remote (Global)|${US}|Dev Platform|startup|custom|railway.app
Render|San Francisco|${US}|Dev Platform|startup|greenhouse|render.com
Netlify|Remote (Global)|${US}|Dev Platform|midsize|greenhouse|netlify.com
Retool|San Francisco|${US}|Dev Tools|midsize|greenhouse|retool.com
Coda|Mountain View|${US}|Productivity SaaS|startup|greenhouse|coda.io
Airtable|San Francisco|${US}|Productivity SaaS|midsize|greenhouse|airtable.com
Asana|San Francisco|${US}|Work Management|enterprise|greenhouse|asana.com
Atlassian|Sydney|${US}|Dev Tools|enterprise|greenhouse|atlassian.com
Monday.com|Tel Aviv|${US}|Work Management|enterprise|greenhouse|monday.com
Slack (Salesforce)|San Francisco|${US}|Collaboration|enterprise|workday|slack.com
Zoom|San Jose|${US}|Collaboration|enterprise|workday|zoom.us
Dropbox|Remote (Global)|${US}|Cloud Storage|enterprise|greenhouse|dropbox.com
Box|Redwood City|${US}|Cloud Storage|enterprise|workday|box.com
Twilio|Remote (Global)|${US}|CPaaS|enterprise|greenhouse|twilio.com
Okta|San Francisco|${US}|Identity|enterprise|workday|okta.com
Salesforce|San Francisco|${US}|CRM|enterprise|workday|salesforce.com
HubSpot|Cambridge|${US}|CRM SaaS|enterprise|greenhouse|hubspot.com
Zendesk|San Francisco|${US}|Support SaaS|enterprise|greenhouse|zendesk.com
ServiceNow|Santa Clara|${US}|Enterprise SaaS|enterprise|custom|servicenow.com
Workday|Pleasanton|${US}|Enterprise SaaS|enterprise|workday|workday.com
Intuit|Mountain View|${US}|Fintech SaaS|enterprise|workday|intuit.com
Block (Square)|San Francisco|${US}|Fintech|enterprise|custom|block.xyz
Plaid|San Francisco|${US}|Fintech Infra|midsize|greenhouse|plaid.com
Brex|San Francisco|${US}|Fintech|midsize|greenhouse|brex.com
Ramp|New York|${US}|Fintech|midsize|greenhouse|ramp.com
Robinhood|Menlo Park|${US}|Brokerage|enterprise|greenhouse|robinhood.com
Chime|San Francisco|${US}|Neobank|enterprise|greenhouse|chime.com
Revolut|London|${UK}|Neobank|enterprise|greenhouse|revolut.com
N26|Berlin|${DE}|Neobank|midsize|greenhouse|n26.com
Monzo|London|${UK}|Neobank|midsize|greenhouse|monzo.com
Wise|London|${UK}|Fintech|enterprise|greenhouse|wise.com
Adyen|Amsterdam|${US}|Payments|enterprise|greenhouse|adyen.com
Klarna|Stockholm|${US}|Fintech|enterprise|greenhouse|klarna.com
Spotify|Stockholm|${US}|Streaming|enterprise|greenhouse|spotify.com
Delivery Hero|Berlin|${DE}|Food Delivery|enterprise|greenhouse|deliveryhero.com
Zalando|Berlin|${DE}|Fashion E-commerce|enterprise|greenhouse|zalando.de
Nubank|Sao Paulo|${US}|Neobank|enterprise|greenhouse|nubank.com.br
Grab|Singapore|${SG}|Mobility|enterprise|greenhouse|grab.com
Sea Group|Singapore|${SG}|E-commerce/Gaming|enterprise|workday|sea.com
Gojek|Jakarta|${SG}|Mobility|enterprise|custom|gojek.io
Shopee|Singapore|${SG}|E-commerce|enterprise|custom|careers.shopee.sg
Carousell|Singapore|${SG}|Classifieds|midsize|lever|carousell.sg
PropertyGuru|Singapore|${SG}|Proptech|midsize|lever|propertyguru.com
DBS Bank|Singapore|${SG}|Banking|enterprise|workday|dbs.com
ByteDance|Singapore|${SG}|Social Media|enterprise|custom|bytedance.com
Careem|Dubai|${AE}|Mobility|enterprise|workday|careem.com
Kitopi|Dubai|${AE}|Food Tech|enterprise|lever|kitopi.com
Noon|Dubai|${AE}|E-commerce|enterprise|custom|noon.com
Talabat|Dubai|${AE}|Food Delivery|enterprise|custom|talabat.com
MNT-Halan|Cairo|${AE}|Fintech|midsize|custom|mnt-halan.com
Flutterwave|Lagos|${US}|Fintech|midsize|greenhouse|flutterwave.com
Paystack|Lagos|${US}|Fintech|midsize|greenhouse|paystack.com
Andela|Remote (Global)|${US}|Talent Platform|midsize|greenhouse|andela.com
Turing|Remote (Global)|${US}|Talent Platform|midsize|lever|turing.com
Toptal|Remote (Global)|${US}|Talent Platform|midsize|custom|toptal.com
Deel|Remote (Global)|${US}|HR Fintech|enterprise|greenhouse|deel.com
Remote.com|Remote (Global)|${US}|HR Fintech|enterprise|greenhouse|remote.com
Oyster HR|Remote (Global)|${US}|HR Fintech|midsize|greenhouse|oysterhr.com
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

import { buildCompanySeedExpansion } from './companySeedExpansion.mjs';

export function buildCompanySeed() {
  const rows = [
    ...parseBlock(INDIA_STARTUPS),
    ...parseBlock(INDIA_GCC),
    ...parseBlock(INDIA_IT),
    ...parseBlock(GLOBAL_REMOTE),
    ...buildCompanySeedExpansion(),
  ];
  const seen = new Set();
  return rows.filter((r) => {
    const key = `${r.name.toLowerCase()}|${r.city.toLowerCase()}`;
    if (!r.name || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
