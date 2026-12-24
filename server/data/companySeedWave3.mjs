/**
 * Company directory seed — expansion wave 3: spacetech/agritech/cleantech/EV India,
 * retail/aerospace/insurance/banking GCCs, Indian banks & PSUs, and global SaaS leaders.
 */

const IN = 'India';
const US = 'United States';
const UK = 'United Kingdom';
const DE = 'Germany';

const WAVE3_INDIA = `
Skyroot Aerospace|Hyderabad|${IN}|Spacetech|startup|custom|skyroot.in
Agnikul Cosmos|Chennai|${IN}|Spacetech|startup|custom|agnikul.in
Pixxel|Bengaluru|${IN}|Spacetech|startup|lever|pixxel.space
Digantara|Bengaluru|${IN}|Spacetech|startup|custom|digantara.co.in
Dhruva Space|Hyderabad|${IN}|Spacetech|startup|custom|dhruvaspace.com
Bellatrix Aerospace|Bengaluru|${IN}|Spacetech|startup|custom|bellatrixaerospace.com
GalaxEye|Bengaluru|${IN}|Spacetech|startup|custom|galaxeye.space
ideaForge|Mumbai|${IN}|Drones|midsize|custom|ideaforge.co.in
NewSpace Research|Bengaluru|${IN}|Drones|startup|custom|newspaceresearch.in
Garuda Aerospace|Chennai|${IN}|Drones|startup|custom|garudaaerospace.com
Ninjacart|Bengaluru|${IN}|Agritech|midsize|lever|ninjacart.com
DeHaat|Gurugram|${IN}|Agritech|midsize|custom|dehaat.com
AgroStar|Pune|${IN}|Agritech|startup|custom|agrostar.in
CropIn|Bengaluru|${IN}|Agritech|midsize|lever|cropin.com
Fasal|Bengaluru|${IN}|Agritech|startup|custom|fasal.co
Vegrow|Bengaluru|${IN}|Agritech|startup|custom|vegrow.in
WayCool|Chennai|${IN}|Agritech|midsize|custom|waycool.in
ReNew Power|Gurugram|${IN}|Renewable Energy|enterprise|workday|renewpower.in
Adani Green|Ahmedabad|${IN}|Renewable Energy|enterprise|workday|adanigreenenergy.com
Tata Power|Mumbai|${IN}|Energy|enterprise|workday|tatapower.com
Greenko|Hyderabad|${IN}|Renewable Energy|enterprise|custom|greenkogroup.com
Fourth Partner Energy|Hyderabad|${IN}|Renewable Energy|midsize|custom|fourthpartner.co
Attero Recycling|Noida|${IN}|Cleantech|startup|custom|attero.in
Lohum|Noida|${IN}|Battery Recycling|startup|custom|lohum.com
GlobalLogic India|Hyderabad|${IN}|ER&D Services|enterprise|workday|globallogic.com
Luxoft India|Bengaluru|${IN}|IT Services|enterprise|custom|luxoft.com
Endava India|Bengaluru|${IN}|IT Services|enterprise|custom|endava.com
Grid Dynamics India|Hyderabad|${IN}|IT Services|midsize|greenhouse|griddynamics.com
EPAM India|Hyderabad|${IN}|IT Services|enterprise|workday|epam.com
Publicis Sapient|Gurugram|${IN}|Consulting|enterprise|workday|publicissapient.com
Thoughtworks India|Chennai|${IN}|Consulting|enterprise|custom|thoughtworks.com
ZS Associates India|Pune|${IN}|Consulting|enterprise|workday|zs.com
Evalueserve|Gurugram|${IN}|Research Services|enterprise|custom|evalueserve.com
Zifo|Chennai|${IN}|Life Sciences IT|midsize|custom|zifornd.com
Saama Technologies|Pune|${IN}|Life Sciences IT|midsize|custom|saama.com
CitiusTech|Mumbai|${IN}|Healthcare IT|enterprise|custom|citiustech.com
Sutherland India|Chennai|${IN}|BPM|enterprise|workday|sutherlandglobal.com
Alorica India|Bengaluru|${IN}|BPM|enterprise|workday|alorica.com
Foundever India|Hyderabad|${IN}|BPM|enterprise|workday|foundever.com
TTEC India|Hyderabad|${IN}|BPM|enterprise|workday|ttec.com
Movate|Bengaluru|${IN}|IT Services|enterprise|custom|movate.com
Tesco Bengaluru|Bengaluru|${IN}|Retail GCC|enterprise|workday|tesco.com
Target India|Bengaluru|${IN}|Retail GCC|enterprise|workday|target.com
Lowes India|Bengaluru|${IN}|Retail GCC|enterprise|workday|lowes.com
Home Depot India|Hyderabad|${IN}|Retail GCC|enterprise|workday|homedepot.com
Best Buy India|Bengaluru|${IN}|Retail GCC|enterprise|workday|bestbuy.com
Gap India|Hyderabad|${IN}|Retail GCC|enterprise|workday|gapinc.com
Nike India|Bengaluru|${IN}|Retail GCC|enterprise|workday|nike.com
Adidas India|Gurugram|${IN}|Retail GCC|enterprise|workday|adidas.com
Ikea India|Bengaluru|${IN}|Retail GCC|enterprise|workday|ikea.com
Costco India|Hyderabad|${IN}|Retail GCC|enterprise|workday|costco.com
Macys India|Bengaluru|${IN}|Retail GCC|enterprise|workday|macys.com
Lululemon India|Bengaluru|${IN}|Retail GCC|enterprise|workday|lululemon.com
Estee Lauder India|Mumbai|${IN}|CPG GCC|enterprise|workday|elcompanies.com
LOreal India|Mumbai|${IN}|CPG GCC|enterprise|workday|loreal.com
Coty India|Mumbai|${IN}|CPG GCC|enterprise|workday|coty.com
Yum Brands India|Hyderabad|${IN}|QSR GCC|enterprise|workday|yum.com
McDonalds India|Mumbai|${IN}|QSR GCC|enterprise|workday|mcdonalds.com
Dominos India|Noida|${IN}|QSR|enterprise|custom|dominosindia.com
Devyani International|Gurugram|${IN}|QSR|enterprise|custom|dil-rjcorp.com
Sapphire Foods|Mumbai|${IN}|QSR|enterprise|custom|sapphirefoods.in
Ingersoll Rand India|Bengaluru|${IN}|Industrial GCC|enterprise|workday|irco.com
Otis India|Bengaluru|${IN}|Industrial GCC|enterprise|workday|otis.com
Kone India|Chennai|${IN}|Industrial GCC|enterprise|workday|kone.com
Alstom India|Bengaluru|${IN}|Rail GCC|enterprise|workday|alstom.com
Wabtec India|Bengaluru|${IN}|Rail GCC|enterprise|workday|wabteccorp.com
Textron India|Hyderabad|${IN}|Aerospace GCC|enterprise|workday|textron.com
Collins Aerospace India|Hyderabad|${IN}|Aerospace GCC|enterprise|workday|collinsaerospace.com
GE Aerospace India|Bengaluru|${IN}|Aerospace GCC|enterprise|workday|geaerospace.com
Boeing India|Chennai|${IN}|Aerospace GCC|enterprise|workday|boeing.com
Airbus India|Bengaluru|${IN}|Aerospace GCC|enterprise|workday|airbus.com
Thales India|Bengaluru|${IN}|Aerospace GCC|enterprise|workday|thalesgroup.com
Safran India|Hyderabad|${IN}|Aerospace GCC|enterprise|workday|safran-group.com
Rolls Royce India|Pune|${IN}|Aerospace GCC|enterprise|workday|rolls-royce.com
Lockheed Martin India|Hyderabad|${IN}|Defense GCC|enterprise|workday|lockheedmartin.com
HAL|Bengaluru|${IN}|Aerospace PSU|enterprise|custom|hal-india.co.in
BEL|Bengaluru|${IN}|Defense PSU|enterprise|custom|bel-india.in
BHEL|New Delhi|${IN}|Energy PSU|enterprise|custom|bhel.com
ISRO|Bengaluru|${IN}|Space PSU|enterprise|custom|isro.gov.in
Mavenir India|Bengaluru|${IN}|Telecom Software|midsize|workday|mavenir.com
Radisys India|Bengaluru|${IN}|Telecom Software|midsize|custom|radisys.com
Jio Platforms|Mumbai|${IN}|Telecom Platform|enterprise|workday|jio.com
Sabre India|Bengaluru|${IN}|Travel Tech GCC|enterprise|workday|sabre.com
Amadeus India|Bengaluru|${IN}|Travel Tech GCC|enterprise|workday|amadeus.com
Expedia India|Gurugram|${IN}|Travel Tech|enterprise|workday|expedia.com
Booking.com India|Bengaluru|${IN}|Travel Tech|enterprise|workday|booking.com
MakeMyTrip|Gurugram|${IN}|Travel Tech|midsize|workday|makemytrip.com
Yatra|Gurugram|${IN}|Travel Tech|midsize|custom|yatra.com
ixigo|Gurugram|${IN}|Travel Tech|midsize|lever|ixigo.com
Cleartrip|Mumbai|${IN}|Travel Tech|midsize|custom|cleartrip.com
EaseMyTrip|New Delhi|${IN}|Travel Tech|midsize|custom|easemytrip.com
OYO|Gurugram|${IN}|Hospitality Tech|enterprise|workday|oyorooms.com
Treebo|Bengaluru|${IN}|Hospitality Tech|startup|custom|treebo.com
FabHotels|Gurugram|${IN}|Hospitality Tech|startup|custom|fabhotels.com
Agoda India|Bengaluru|${IN}|Travel Tech GCC|enterprise|workday|agoda.com
Swiss Re India|Bengaluru|${IN}|Reinsurance GCC|enterprise|workday|swissre.com
Munich Re India|Mumbai|${IN}|Reinsurance GCC|enterprise|workday|munichre.com
Allianz India|Trivandrum|${IN}|Insurance GCC|enterprise|workday|allianz.com
AXA India|Pune|${IN}|Insurance GCC|enterprise|workday|axa.com
Aon India|Gurugram|${IN}|Insurance GCC|enterprise|workday|aon.com
Marsh McLennan India|Mumbai|${IN}|Insurance GCC|enterprise|workday|marshmclennan.com
Willis Towers Watson India|Mumbai|${IN}|Insurance GCC|enterprise|workday|wtwco.com
MetLife India|Noida|${IN}|Insurance GCC|enterprise|workday|metlife.com
Sun Life India|Gurugram|${IN}|Insurance GCC|enterprise|workday|sunlife.com
Manulife India|Mumbai|${IN}|Insurance GCC|enterprise|workday|manulife.com
HDFC Life|Mumbai|${IN}|Insurance|enterprise|workday|hdfclife.com
ICICI Prudential|Mumbai|${IN}|Insurance|enterprise|workday|iciciprulife.com
SBI Life|Mumbai|${IN}|Insurance|enterprise|custom|sbilife.co.in
Max Life|Gurugram|${IN}|Insurance|enterprise|custom|maxlifeinsurance.com
HDFC Bank|Mumbai|${IN}|Banking|enterprise|workday|hdfcbank.com
ICICI Bank|Mumbai|${IN}|Banking|enterprise|workday|icicibank.com
Axis Bank|Mumbai|${IN}|Banking|enterprise|workday|axisbank.com
Kotak Mahindra|Mumbai|${IN}|Banking|enterprise|workday|kotak.com
IndusInd Bank|Mumbai|${IN}|Banking|enterprise|workday|indusind.com
Yes Bank|Mumbai|${IN}|Banking|enterprise|workday|yesbank.in
Federal Bank|Kochi|${IN}|Banking|enterprise|custom|federalbank.co.in
South Indian Bank|Thrissur|${IN}|Banking|enterprise|custom|southindianbank.com
Karur Vysya Bank|Karur|${IN}|Banking|enterprise|custom|kvb.co.in
RBL Bank|Mumbai|${IN}|Banking|enterprise|custom|rblbank.com
DCB Bank|Mumbai|${IN}|Banking|midsize|custom|dcbbank.com
CSB Bank|Thrissur|${IN}|Banking|midsize|custom|csb.co.in
State Bank of India|Mumbai|${IN}|Banking PSU|enterprise|custom|sbi.co.in
Bank of Baroda|Mumbai|${IN}|Banking PSU|enterprise|custom|bankofbaroda.in
Punjab National Bank|New Delhi|${IN}|Banking PSU|enterprise|custom|pnbindia.in
Union Bank of India|Mumbai|${IN}|Banking PSU|enterprise|custom|unionbankofindia.co.in
Indian Bank|Chennai|${IN}|Banking PSU|enterprise|custom|indianbank.in
NSE India|Mumbai|${IN}|Exchange|enterprise|custom|nseindia.com
BSE India|Mumbai|${IN}|Exchange|enterprise|custom|bseindia.com
CDSL|Mumbai|${IN}|Depository|enterprise|custom|cdslindia.com
NSDL|Mumbai|${IN}|Depository|enterprise|custom|nsdl.co.in
CAMS|Chennai|${IN}|RTA|enterprise|custom|camsonline.com
KFintech|Hyderabad|${IN}|RTA|midsize|custom|kfintech.com
Groww Investech|Bengaluru|${IN}|Wealthtech|midsize|lever|groww.in
Subex|Bengaluru|${IN}|Telecom Software|midsize|custom|subex.com
Tejas Networks|Bengaluru|${IN}|Telecom Equipment|midsize|custom|tejasnetworks.com
Sterlite Technologies|Pune|${IN}|Telecom Equipment|enterprise|custom|stl.tech
Hughes Communications India|Gurugram|${IN}|Satellite Comms|midsize|custom|hughes.in
Tata Play|Mumbai|${IN}|Media|enterprise|custom|tataplay.com
Dish TV|Noida|${IN}|Media|midsize|custom|dishd2h.com
Sun TV Network|Chennai|${IN}|Media|enterprise|custom|suntv.in
Zee Entertainment|Mumbai|${IN}|Media|enterprise|custom|zee.com
Sony Pictures India|Mumbai|${IN}|Media|enterprise|workday|sonypictures.com
Viacom18|Mumbai|${IN}|Media|enterprise|custom|viacom18.com
Times Internet|Gurugram|${IN}|Media Tech|enterprise|custom|timesinternet.in
HT Media|New Delhi|${IN}|Media|enterprise|custom|htmedia.in
Network18|Mumbai|${IN}|Media|enterprise|custom|network18online.com
Dainik Bhaskar|Bhopal|${IN}|Media|enterprise|custom|bhaskar.com
Airtel X Labs|Gurugram|${IN}|Telecom Software|midsize|workday|airtel.in
Jio Tesseract|Mumbai|${IN}|XR|startup|custom|tesseract.in
ImaginXP|Pune|${IN}|Edtech|startup|custom|imaginxp.com
Sunstone Eduversity|Gurugram|${IN}|Edtech|startup|custom|sunstone.in
Leverage Edu|New Delhi|${IN}|Edtech|startup|lever|leverageedu.com
upGrad Abroad|Mumbai|${IN}|Edtech|midsize|lever|upgrad.com
Great Learning|Gurugram|${IN}|Edtech|midsize|custom|greatlearning.in
Emeritus India|Mumbai|${IN}|Edtech|midsize|lever|emeritus.org
Simplilearn|Bengaluru|${IN}|Edtech|midsize|lever|simplilearn.com
KnowledgeHut|Bengaluru|${IN}|Edtech|startup|custom|knowledgehut.com
Intellipaat|Jaipur|${IN}|Edtech|midsize|custom|intellipaat.com
Edureka|Bengaluru|${IN}|Edtech|midsize|custom|edureka.co
Bizgurukul|Noida|${IN}|Edtech|startup|custom|bizgurukul.com
NxtWave|Hyderabad|${IN}|Edtech|midsize|lever|nxtwave.tech
AccioJob|Gurugram|${IN}|Edtech|startup|custom|acciojob.com
Newton School|Bengaluru|${IN}|Edtech|startup|lever|newtonschool.co
Coding Ninjas|Gurugram|${IN}|Edtech|midsize|custom|codingninjas.com
GeeksforGeeks|Noida|${IN}|Edtech|midsize|custom|geeksforgeeks.org
`;

const WAVE3_GLOBAL = `
Palo Alto Networks|Santa Clara|${US}|Security|enterprise|workday|paloaltonetworks.com
CrowdStrike|Austin|${US}|Security|enterprise|greenhouse|crowdstrike.com
Zscaler|San Jose|${US}|Security|enterprise|workday|zscaler.com
Okta|San Francisco|${US}|Identity|midsize|workday|okta.com
CyberArk|Newton|${US}|Security|enterprise|workday|cyberark.com
Wiz|New York|${US}|Cloud Security|midsize|greenhouse|wiz.io
Orca Security|Los Angeles|${US}|Cloud Security|startup|greenhouse|orca.security
Samsara|San Francisco|${US}|IoT SaaS|enterprise|greenhouse|samsara.com
Toast|Boston|${US}|Restaurant SaaS|midsize|greenhouse|toasttab.com
Square|San Francisco|${US}|Fintech|enterprise|greenhouse|squareup.com
Shopify|Ottawa|${US}|E-commerce Platform|enterprise|workday|shopify.com
BigCommerce|Austin|${US}|E-commerce Platform|midsize|greenhouse|bigcommerce.com
Wix|Tel Aviv|${US}|Web Platform|midsize|workday|wix.com
Squarespace|New York|${US}|Web Platform|midsize|workday|squarespace.com
Contentful|Berlin|${DE}|CMS|midsize|greenhouse|contentful.com
Sanity|Remote (Global)|${US}|CMS|startup|greenhouse|sanity.io
Strapi|Remote (Global)|${US}|CMS|startup|greenhouse|strapi.io
Cloudinary|Santa Clara|${US}|Media SaaS|midsize|greenhouse|cloudinary.com
Mux|San Francisco|${US}|Video API|startup|greenhouse|mux.com
Agora|Santa Clara|${US}|CPaaS|midsize|workday|agora.io
LiveKit|Remote (Global)|${US}|Video Infrastructure|startup|greenhouse|livekit.io
Sendbird|San Mateo|${US}|CPaaS|midsize|greenhouse|sendbird.com
Stream|Amsterdam|${US}|CPaaS|startup|greenhouse|getstream.io
PubNub|San Francisco|${US}|CPaaS|startup|greenhouse|pubnub.com
Ably|London|${UK}|CPaaS|startup|greenhouse|ably.com
MessageBird|Amsterdam|${US}|CPaaS|midsize|greenhouse|messagebird.com
Vonage|Holmdel|${US}|CPaaS|enterprise|workday|vonage.com
Infobip|Zagreb|${US}|CPaaS|enterprise|workday|infobip.com
Sinch|Stockholm|${US}|CPaaS|enterprise|workday|sinch.com
RingCentral|Belmont|${US}|UCaaS|enterprise|workday|ringcentral.com
Zoom|San Jose|${US}|UCaaS|enterprise|workday|zoom.us
Dialpad|San Francisco|${US}|UCaaS|midsize|greenhouse|dialpad.com
Aircall|Paris|${US}|UCaaS|midsize|greenhouse|aircall.io
Gong|San Francisco|${US}|Revenue AI|midsize|greenhouse|gong.io
Clari|Sunnyvale|${US}|Revenue SaaS|midsize|greenhouse|clari.com
Outreach|Seattle|${US}|Sales SaaS|midsize|greenhouse|outreach.io
Salesloft|Atlanta|${US}|Sales SaaS|midsize|greenhouse|salesloft.com
Apollo.io|San Francisco|${US}|Sales SaaS|midsize|greenhouse|apollo.io
ZoomInfo|Waltham|${US}|Sales Intelligence|enterprise|workday|zoominfo.com
6sense|San Francisco|${US}|ABM SaaS|midsize|greenhouse|6sense.com
Demandbase|San Francisco|${US}|ABM SaaS|midsize|greenhouse|demandbase.com
Iterable|San Francisco|${US}|Martech|midsize|greenhouse|iterable.com
Braze|New York|${US}|Martech|midsize|greenhouse|braze.com
Klaviyo|Boston|${US}|Martech|midsize|greenhouse|klaviyo.com
Mailchimp|Atlanta|${US}|Martech|midsize|workday|mailchimp.com
Customer.io|Remote (Global)|${US}|Martech|startup|greenhouse|customer.io
Attentive|New York|${US}|Martech|midsize|greenhouse|attentive.com
Hootsuite|Vancouver|${US}|Social Media SaaS|midsize|greenhouse|hootsuite.com
Sprout Social|Chicago|${US}|Social Media SaaS|midsize|greenhouse|sproutsocial.com
Later|Vancouver|${US}|Social Media SaaS|startup|greenhouse|later.com
Brandwatch|Brighton|${UK}|Social Media SaaS|midsize|greenhouse|brandwatch.com
Meltwater|Oslo|${US}|Media Intelligence|enterprise|workday|meltwater.com
SimilarWeb|Tel Aviv|${US}|Analytics SaaS|midsize|greenhouse|similarweb.com
Semrush|Boston|${US}|SEO SaaS|midsize|greenhouse|semrush.com
Ahrefs|Singapore|${US}|SEO SaaS|startup|custom|ahrefs.com
Workday|Pleasanton|${US}|HR SaaS|enterprise|workday|workday.com
UKG|Weston|${US}|HR SaaS|enterprise|workday|ukg.com
ADP|Roseland|${US}|HR SaaS|enterprise|workday|adp.com
Paylocity|Schaumburg|${US}|HR SaaS|midsize|workday|paylocity.com
Paycom|Oklahoma City|${US}|HR SaaS|enterprise|workday|paycom.com
Rippling|San Francisco|${US}|HR SaaS|midsize|greenhouse|rippling.com
Gusto|San Francisco|${US}|HR SaaS|midsize|greenhouse|gusto.com
Justworks|New York|${US}|HR SaaS|midsize|greenhouse|justworks.com
TriNet|Dublin|${US}|HR SaaS|enterprise|workday|trinet.com
Personio|Munich|${DE}|HR SaaS|midsize|greenhouse|personio.com
HiBob|Tel Aviv|${US}|HR SaaS|midsize|greenhouse|hibob.com
Lattice|San Francisco|${US}|HR SaaS|midsize|greenhouse|lattice.com
Culture Amp|Melbourne|${US}|HR SaaS|midsize|greenhouse|cultureamp.com
15Five|Remote (Global)|${US}|HR SaaS|startup|greenhouse|15five.com
Greenhouse Software|New York|${US}|ATS SaaS|midsize|greenhouse|greenhouse.com
Lever|San Francisco|${US}|ATS SaaS|midsize|lever|lever.co
SmartRecruiters|San Francisco|${US}|ATS SaaS|midsize|greenhouse|smartrecruiters.com
Ashby|San Francisco|${US}|ATS SaaS|startup|greenhouse|ashbyhq.com
Gem|San Francisco|${US}|Recruiting SaaS|startup|greenhouse|gem.com
Eightfold AI|Santa Clara|${US}|HR AI|midsize|greenhouse|eightfold.ai
Phenom|Philadelphia|${US}|HR AI|midsize|greenhouse|phenom.com
Beamery|London|${UK}|HR AI|startup|greenhouse|beamery.com
SeekOut|Seattle|${US}|HR AI|startup|greenhouse|seekout.com
Paradox AI|Scottsdale|${US}|HR AI|midsize|greenhouse|paradox.ai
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
    })
    .filter((r) => r.name && r.careersUrl);
}

export function buildCompanySeedWave3() {
  return [...parseBlock(WAVE3_INDIA), ...parseBlock(WAVE3_GLOBAL)];
}
