import { artisan } from '../app/demo/chantier';
import { key } from './details';

// Annuaire fictif : aucune coordonnée réelle, aucune entreprise existante.
type Pro = { name:string; city:string; governorate:string; trades:string[]; type:string; years:number; availability:string; from?:string; rating:number; reviews:number; about:string; photos:[string,string,number][] };
const pro=(name:string,city:string,governorate:string,trades:string[],type:string,years:number,availability:string,rating:number,reviews:number,about:string,photos:Pro['photos']=[],from?:string):Pro=>
  ({name,city,governorate,trades,type,years,availability,rating,reviews,about,photos,from});

export const pros:Pro[] = [
  pro(artisan,'Sousse','Sousse',['Carrelage'],'artisan',14,'scheduled',4.7,9,'Pose de grès grand format, faïence et pierre naturelle. Calepinage remis avant chaque chantier.',[['sejour','Séjour en grès mat 60 × 60',2026],['moderniser','Boutique à Sfax',2026],['terrasse','Terrasse antidérapante',2025],['sdb','Salle de bains toute hauteur',2025]],'2027-01-20'),
  pro('Aqua Maison','Sousse','Sousse',['Plomberie'],'company',11,'available',4.6,17,'Réseaux encastrés, salles de bains et recherche de fuite.',[['sdb','Douche à l’italienne',2026],['cuisine','Réseaux d’une cuisine ouverte',2025]]),
  pro('Lumière du Sahel','Monastir','Monastir',['Électricité'],'company',9,'available',4.5,21,'Tableaux, éclairage et préparation domotique.',[['etage','Éclairage d’un étage',2026]]),
  pro('Couleur Jasmin','Hammam Sousse','Sousse',['Peinture','Enduits'],'artisan',16,'scheduled',4.8,26,'Peinture intérieure, façades et finitions décoratives.',[['chambre','Chambre aux tons sable',2026],['rafraichir','Rafraîchissement complet',2025]],'2027-01-13'),
  pro('Sahel Bâtiment','Sousse','Sousse',['Gros œuvre','Terrassement'],'general_contractor',22,'to_discuss',4.4,31,'Villas et petits immeubles, équipe encadrée sur place.',[['chantier','Structure d’une villa R+1',2026],['r1','Villa livrée',2025]]),
  pro('Fenêtres du Sud','Sfax','Sfax',['Menuiserie aluminium'],'company',13,'available',4.3,14,'Châssis à rupture de pont thermique et vitrines.',[['facade','Façade vitrée',2026]]),
  pro('Bois & Cuisine','Nabeul','Nabeul',['Menuiserie bois'],'company',18,'scheduled',4.7,19,'Cuisines équipées, portes et dressings fabriqués en atelier.',[['cuisineeq','Cuisine équipée',2026],['cuisine','Îlot central',2025]],'2027-02-08'),
  pro('Carthage Carrelage','Tunis','Tunis',['Carrelage'],'company',8,'available',4.2,12,'Appartements, commerces et parties communes.',[['maison','Sol d’une maison',2025]]),
  pro('Nord Rénovation','Ariana','Ariana',['Carrelage','Peinture','Électricité','Plomberie'],'general_contractor',12,'available',4.4,23,'Rénovation tous corps d’état avec un seul interlocuteur.',[['renover','Appartement rénové',2026]]),
  pro('Volt & Maison','Tunis','Tunis',['Électricité'],'independent_professional',6,'to_discuss',4.1,7,'Mise aux normes et dépannage.'),
  pro('Cap Étanche','Bizerte','Bizerte',['Étanchéité'],'company',15,'available',4.6,16,'Toitures-terrasses et bassins, essais de mise en eau.'),
  pro('Jardins du Sahel','Mahdia','Mahdia',['Jardin et espaces verts'],'artisan',10,'available',4.9,11,'Jardins secs, arrosage économe et oliviers.',[['jardin','Jardin méditerranéen',2026],['exterieur','Entrée paysagée',2025]]),
  pro('Air du Sud','Sfax','Sfax',['Climatisation'],'company',7,'scheduled',4.3,9,'Pose, mise en service et entretien.',[],'2027-01-18'),
  pro('Staff du Sahel','Msaken','Sousse',['Faux plafonds'],'artisan',12,'available',4.5,10,'Plafonds suspendus, corniches et acoustique.',[['piece','Plafond d’un séjour',2026]]),
  pro('Bureau Atlas','Sousse','Sousse',['Études techniques'],'independent_professional',20,'to_discuss',4.8,8,'Relevés, structure et suivi technique.'),
  pro('Sahel Finitions','Monastir','Monastir',['Enduits'],'artisan',9,'available',4.2,6,'Enduits projetés et reprises.'),
  pro('Fer & Ligne','Sousse','Sousse',['Ferronnerie'],'artisan',17,'available',4.6,13,'Garde-corps, portails et pergolas.'),
];
export const proId = (name:string) => name===artisan ? key(4) : key(30000+pros.findIndex(p=>p.name===name)*100);

const opinions=[
  [5,'Travail soigné, protections en place chaque soir et calepinage respecté jusqu’au dernier carreau.','Inès M.','Sfax','2026-09','Merci Inès, la boutique est superbe avec ce sol effet béton.'],
  [5,'Équipe ponctuelle et disponible pour expliquer les choix de pose. Le résultat est très régulier.','Karim B.','Monastir','2026-06',null],
  [4,'Belle finition. Deux jours de retard à cause d’une livraison, annoncés à l’avance.','Leïla T.','Médenine','2026-03','Merci pour votre patience pendant la livraison des pierres.'],
  [5,'Devis clair, prix respecté et chantier rendu propre.','Hatem S.','Sousse','2025-11',null],
  [4,'Bon contact et conseils utiles pour le choix des joints extérieurs.','Rim A.','Nabeul','2025-08',null],
] as const;
export const reviewsOf = (name:string) => {
  const seed=pros.findIndex(p=>p.name===name);
  const own=name===artisan?opinions:[1,2,3].map(i=>opinions[(seed+i)%opinions.length]);
  return own.map(([rating,comment,author,governorate,month,response],i)=>({id:key(40000+seed*10+i),rating,
    criteria:{quality:rating,deadlines:rating===4?4:5,budget:5,communication:rating,cleanliness:5},
    comment:name===artisan?comment:['Intervention conforme au devis et chantier laissé propre.','Bonne communication pendant les travaux, délais tenus.','Équipe sérieuse, je referai appel à eux pour la suite.'][i],
    author,governorate,month,edited:false,response:name===artisan&&response?{body:response,created_at:month+'-28T10:00:00Z'}:null}));
};
export const summaryOf = (p:Pro) => {
  const five=Math.round(p.reviews*Math.max(0,p.rating-4)), four=p.reviews-five;
  return {average:p.rating,count:p.reviews,distribution:{1:0,2:0,3:0,4:four,5:five},
    criteria:{quality:p.rating,deadlines:Math.max(4,p.rating-.2),budget:p.rating,communication:p.rating,cleanliness:4.6}};
};
const assetId = (seed:number,i:number) => key(50000+seed*100+i);
export const assetPath = (id:unknown) => pros.flatMap((p,seed)=>p.photos.map(([photo],i)=>[assetId(seed,i),photo])).find(([k])=>k===id)?.[1];
export const portfolioOf = (p:Pro) => {
  const seed=pros.indexOf(p);
  return p.photos.map(([photo,title,year],i)=>({id:key(60000+seed*100+i),title,description:'Réalisation fictive présentée pour la démonstration.',completed_year:year,
    approximate_location:p.city,trade:p.trades[0],status:'published',publication_consent:true,
    assets:[{id:assetId(seed,i),caption:title,mime_type:'image/webp',asset_kind:'photo',original_name:photo+'.webp',status:'approved',public_consent:true}]}));
};
export const directory = () => pros.map(p=>({id:proId(p.name),name:p.name,city:p.city,governorate:p.governorate,areas:[p.governorate],trades:p.trades,
  contractor_type:p.type,presentation:p.about,years_experience:p.years,availability:p.availability,available_from:p.from??null,logo_id:null,
  portfolio_count:p.photos.length,rating_average:p.rating,rating_count:p.reviews,verification_status:'verified'}));
export const publicProfile = (id:unknown,preview:boolean) => {
  const p=pros.find(x=>proId(x.name)===id);
  return p && {id,name:p.name,contractor_type:p.type,presentation:p.about,verification_status:'verified',preview,years_experience:p.years,
    availability:p.availability,available_from:p.from??null,city:p.city,governorate:p.governorate,founded_year:2026-p.years,specialties:p.trades.join(', '),
    trades:p.trades,areas:[{governorate:p.governorate}],logo_id:null,portfolio:portfolioOf(p),rating:summaryOf(p)};
};

// Conversations : [chantier, client, professionnel, non lus côté client, côté artisan, messages].
export const talks:[string,string,string,number,number,[string,'client'|'artisan',string][]][] = [
  ['Villa Jasmin · Sousse','Inès','Aqua Maison',2,0,[
    ['2026-12-18T09:10:00Z','artisan','Les essais de pression sont bons à l’étage. Je pose les bâtis des toilettes lundi.'],
    ['2026-12-18T10:02:00Z','client','Parfait. Pensez à la réservation du lave-linge dans la buanderie.'],
    ['2026-12-21T16:20:00Z','artisan','Réservation faite. Il me manque votre choix de robinetterie pour la suite parentale.'],
    ['2026-12-22T08:05:00Z','artisan','Le fournisseur garde le modèle noir mat jusqu’à lundi.']]],
  ['Villa Jasmin · Sousse','Inès','Couleur Jasmin',0,0,[
    ['2026-12-16T13:00:00Z','client','Bonjour, le début est-il toujours prévu le 13 janvier ?'],
    ['2026-12-16T15:30:00Z','artisan','Oui, dès que les joints du carrelage sont secs. J’apporte les échantillons la semaine d’avant.']]],
  ['Appartement Les Berges · Tunis','Inès','Aqua Maison',1,0,[
    ['2026-12-20T09:00:00Z','client','Votre offre est retenue pour la plomberie. Quand pouvez-vous passer voir la colonne d’eau ?'],
    ['2026-12-21T17:45:00Z','artisan','Mardi matin si le gardien peut ouvrir le local technique.']]],
  ['Local commercial · Sfax','Inès',artisan,0,0,[
    ['2026-08-07T16:00:00Z','artisan','Le sol est terminé, circulation possible dès lundi.'],
    ['2026-08-08T09:00:00Z','client','Très beau résultat, merci. Je garde les deux cartons de réserve.']]],
  ['Résidence El Yasmine · Monastir','Karim',artisan,0,2,[
    ['2026-12-17T08:00:00Z','client','L’appartement 3 est libre à partir de lundi.'],
    ['2026-12-17T08:40:00Z','artisan','Bien reçu, deux poseurs y seront dès 8 heures.'],
    ['2026-12-21T14:10:00Z','client','La livraison des plinthes est arrivée, 42 cartons au sous-sol.'],
    ['2026-12-22T07:50:00Z','client','Pouvez-vous me confirmer la date de l’escalier B ?']]],
  ['Maison Corail · Djerba','Leïla',artisan,0,1,[
    ['2026-12-10T10:00:00Z','artisan','Je propose de commencer par les galeries pour garder l’accès au patio.'],
    ['2026-12-19T11:25:00Z','client','D’accord. La pierre sera sur place le 20 janvier.']]],
  ['Hall d’immeuble · Ariana','Syndic Les Pins',artisan,0,0,[
    ['2026-12-15T09:30:00Z','client','Merci pour l’offre. Pouvez-vous garder un passage libre le soir ?'],
    ['2026-12-15T11:00:00Z','artisan','Oui, nous travaillons par demi-hall avec un cheminement protégé.']]],
];
