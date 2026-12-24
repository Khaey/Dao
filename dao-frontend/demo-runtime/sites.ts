import { artisan, envelope, gallery, stages, title, type Site } from '../app/demo/chantier';
import { ids, key } from './details';

// Tous les chantiers, noms, prix et entreprises sont fictifs. Un site = un chantier, avec sa plage d'identifiants.

export const governorates = ['Sousse','Tunis','Nabeul','Sfax','Monastir','Ariana','Bizerte','Mahdia','Médenine'];
export const governorateId = (name:string) => name==='Sousse' ? key(9) : key(20+governorates.indexOf(name));

export const trades:Record<string,string> = {
  etudes:'Études techniques',terrassement:'Terrassement',structure:'Gros œuvre',toiture:'Étanchéité',eau:'Plomberie',electricite:'Électricité',
  alu:'Menuiserie aluminium',sol:'Carrelage',peinture:'Peinture',bois:'Menuiserie bois',enduits:'Enduits',platre:'Faux plafonds',
  clim:'Climatisation',metal:'Ferronnerie',jardin:'Jardin et espaces verts',
};
export const tradeId = (slug:string) => key(ids(slug==='terrasse'?'sol':slug)+3);

const photos=(rows:string[][])=>rows.map(([id,lot,name,date])=>({id,lot,name,date}));

export const sites:Site[] = [
  {base:0,title,place:'Sousse',client:'Inès',type:'construction',surface:180,stage:'in_progress',status:'published',createdAt:'2026-04-15T09:00:00Z',
    about:'Villa R+1 à Sousse, terrain de 206 m². Finitions intérieures et terrasse.',envelope,estimate:[315000000,345000000],stages,gallery},
  {base:100000,title:'Appartement Les Berges · Tunis',place:'Tunis',client:'Inès',type:'renovation',surface:112,stage:'not_started',status:'published',createdAt:'2026-12-02T09:00:00Z',
    about:'Rénovation complète d’un appartement S+3 au deuxième étage, ascenseur disponible.',envelope:78000000,estimate:[64000000,76000000],stages:[],gallery:[],deadline:9,start:'2027-01-18',
    lots:[
      {slug:'eau',title:'Plomberie et salle de bains',scope:'Remplacement des réseaux, douche à l’italienne et meuble vasque',budget:16000,start:'2027-01-18',winner:'Aqua Maison',offers:[
        ['Aqua Maison',14800,16,'Réseaux multicouches, douche et essais compris',''],['Nord Rénovation',16900,20,'Fourniture et pose, évacuation des gravats','Robinetterie au choix du client']]},
      {slug:'electricite',title:'Électricité et éclairage',scope:'Mise aux normes du tableau, 42 points lumineux et prises',budget:12500,start:'2027-01-25',offers:[
        ['Lumière du Sahel',11900,12,'Tableau neuf, câblage et appareillage blanc',''],['Nord Rénovation',12750,14,'Tableau neuf et essais','Luminaires décoratifs'],['Volt & Maison',11200,18,'Câblage et appareillage, sans saignées dans la cuisine','Reprise d’enduit']]},
      {slug:'sol',title:'Carrelage séjour et cuisine',scope:'Dépose de l’ancien sol puis pose de grès cérame 80 × 80 sur 74 m²',budget:10500,start:'2027-02-08',offers:[
        ['Carthage Carrelage',9400,15,'Pose sur 74 m², joints compris','Dépose de l’ancien sol'],['Nord Rénovation',11300,10,'Dépose, fourniture et pose','']]},
      {slug:'peinture',title:'Peinture complète',scope:'Murs et plafonds, 310 m² développés, finition mate lessivable',budget:7800,start:'2027-02-22',offers:[
        ['Couleur Jasmin',7300,12,'Préparation, impression et deux couches',''],['Nord Rénovation',7950,9,'Préparation et deux couches','Plafonds de la cuisine']]},
      {slug:'bois',title:'Cuisine équipée',scope:'Caissons hydrofuges, plan en quartz et éclairage intégré',budget:19000,start:'2027-03-01',offers:[]},
    ]},
  {base:200000,title:'Terrasse · Villa Jasmin',place:'Sousse',client:'Inès',type:'extension',surface:40,stage:'not_started',status:'published',createdAt:'2026-12-14T09:00:00Z',
    projectId:key(8),publicationId:key(6),about:'Pose seule sur 40 m² de terrasse, carreaux fournis par le client.',envelope:2200000,estimate:[1400000,2100000],stages:[],gallery:[],deadline:14,start:'2027-01-13',
    lots:[{slug:'terrasse',title:'Pose de carrelage antidérapant',scope:'Pose seule sur 40 m² de terrasse, carreaux fournis par le client.',budget:2000,start:'2027-01-13',offers:[
      ['Carthage Carrelage',1780,8,'Pose et joints extérieurs',''],['Nord Rénovation',1950,6,'Pose, joints et nettoyage','Reprise des pentes']]}]},
  {base:300000,title:'Local commercial · Sfax',place:'Sfax',client:'Inès',type:'renovation',surface:95,stage:'completed',status:'published',createdAt:'2026-05-04T09:00:00Z',
    about:'Aménagement d’une boutique de 95 m² en rez-de-chaussée, livrée en septembre.',envelope:46000000,estimate:[36000000,43000000],
    stages:[
      ['electricite','Électricité de la boutique','Lumière du Sahel',8600,100,8600,'2026-06-08','2026-06-26','Tableau, rails d’éclairage et prises en vitrine'],
      ['platre','Faux plafond acoustique','Staff du Sahel',6900,100,6900,'2026-06-29','2026-07-17','95 m² de dalles et réservations pour les spots'],
      ['sol','Sol de la boutique',artisan,9200,100,9200,'2026-07-20','2026-08-07','Grès effet béton 60 × 120 sur 95 m²'],
      ['peinture','Peinture et enseigne intérieure','Couleur Jasmin',5400,100,5400,'2026-08-10','2026-08-28','Murs, réserve et mur de marque'],
      ['alu','Vitrine et porte automatique','Fenêtres du Sud',11300,100,11300,'2026-08-17','2026-09-11','Vitrine de 5,40 m et porte coulissante'],
    ],
    gallery:photos([['moderniser','sol','Sol posé dans la surface de vente','2026-08-06'],['analyse','electricite','Contrôle des réseaux','2026-06-25'],['piece','platre','Plafond terminé','2026-07-16'],['facade','alu','Vitrine · réception des châssis','2026-09-10'],['rafraichir','peinture','Couleurs de la boutique','2026-08-27']])},
  {base:400000,title:'Piscine et jardin · Hammamet',place:'Nabeul',client:'Inès',type:'extension',surface:260,stage:'not_started',status:'draft',review:'dao_review',createdAt:'2026-12-18T09:00:00Z',
    about:'Bassin de 8 × 4 m, plage en travertin et plantations méditerranéennes.',envelope:62000000,estimate:[48000000,60000000],stages:[],gallery:[],start:'2027-03-01',
    lots:[
      {slug:'terrassement',title:'Terrassement du bassin',scope:'Fouille de 48 m³ et évacuation des terres',budget:7500,start:'2027-03-01',offers:[]},
      {slug:'structure',title:'Bassin en béton armé',scope:'Radier et voiles pour un bassin de 8 × 4 m',budget:26000,start:'2027-03-15',offers:[]},
      {slug:'sol',title:'Plage de piscine',scope:'60 m² de travertin antidérapant',budget:11500,start:'2027-04-26',offers:[]},
      {slug:'jardin',title:'Plantations et arrosage',scope:'Massifs, oliviers et arrosage goutte à goutte',budget:8000,start:'2027-05-10',offers:[]},
    ]},
  {base:500000,title:'Maison de famille · Nabeul',place:'Nabeul',client:'Inès',type:'renovation',surface:140,stage:'not_started',status:'draft',createdAt:'2026-12-21T09:00:00Z',
    about:'Première description à compléter : façade, étanchéité de la terrasse et menuiseries.',envelope:null,estimate:[0,0],stages:[],gallery:[],
    lots:[
      {slug:'toiture',title:'Étanchéité de la terrasse',scope:'90 m² à reprendre, pentes à vérifier',budget:null,start:'2027-04-05',offers:[]},
      {slug:'alu',title:'Remplacement des fenêtres',scope:'Neuf fenêtres et une porte-fenêtre en double vitrage',budget:null,start:'2027-04-19',offers:[]},
    ]},
  // Autres clients de l'Artisan.
  {base:600000,title:'Résidence El Yasmine · Monastir',place:'Monastir',client:'Karim',type:'construction',surface:640,stage:'in_progress',status:'published',createdAt:'2026-07-06T09:00:00Z',
    about:'Six appartements et parties communes.',envelope:null,estimate:[0,0],
    stages:[['sol','Carrelage des six appartements',artisan,48600,35,14600,'2026-11-16','2027-03-05','Grès cérame 60 × 60 sur 540 m², escaliers compris'],
      ['eau','Faïence des salles de bains',artisan,17400,15,3500,'2026-12-07','2027-03-19','Faïence toute hauteur dans neuf salles d’eau']],
    gallery:photos([['construire','sol','Livraison des palettes','2026-11-17'],['etage','sol','Appartement 2 · pose terminée','2026-12-11'],['sdb','eau','Salle d’eau témoin','2026-12-18']])},
  {base:700000,title:'Maison Corail · Djerba',place:'Médenine',client:'Leïla',type:'renovation',surface:210,stage:'not_started',status:'published',createdAt:'2026-10-20T09:00:00Z',
    about:'Rénovation d’un houch avec patio.',envelope:null,estimate:[0,0],
    stages:[['sol','Patio et galeries en pierre',artisan,22800,0,0,'2027-01-25','2027-03-02','Pierre naturelle sur 130 m² et bordures']],gallery:[]},
  // Consultations ouvertes à l'Artisan.
  ...([
    [800000,'Cuisine et salle de bains · Monastir','Monastir','Salma','renovation',34,'Appartement occupé, travaux par pièce.',9500,4,'2027-01-11',[['sol','Carrelage et faïence','Sol 34 m² et faïence toute hauteur dans la salle de bains',8200],['eau','Appareils sanitaires','Remplacement de la baignoire par une douche',4300]]],
    [900000,'Hall d’immeuble · Ariana','Ariana','Syndic Les Pins','repair',85,'Réfection du hall et de l’escalier sans fermer l’accès aux habitants.',21000,11,'2027-02-01',[['sol','Sol du hall et marches','Dépose puis granit poli sur 85 m² et 38 marches',21000]]],
    [1000000,'Restaurant de plage · Mahdia','Mahdia','Hédi','construction',190,'Ouverture prévue avant l’été, terrasse face à la mer.',64000,19,'2027-02-15',[['sol','Sol antidérapant','Grès R11 sur 190 m², cuisine et terrasse',23500],['peinture','Peinture alimentaire','Cuisine et réserve, 160 m²',6200],['metal','Pergola et garde-corps','Structure galvanisée de 48 m²',28000]]],
    [1100000,'Plage de piscine · Hammamet','Nabeul','Nadia','extension',72,'Tour de bassin et douche extérieure.',14500,23,'2027-03-08',[['sol','Travertin et margelles','72 m² de travertin adouci et 26 m de margelles',14500]]],
    [1200000,'École privée · Bizerte','Bizerte','Groupe Horizon','renovation',410,'Travaux pendant les vacances de printemps, deux équipes conseillées.',58000,30,'2027-03-22',[['sol','Quatre salles de classe','Grès U4P4 sur 260 m²',31500],['peinture','Peinture des couloirs','Peinture lessivable sur 520 m²',14800]]],
  ] as const).map(([base,name,place,client,type,surface,about,budget,deadline,start,lots]):Site=>({base,title:name,place,client,type,surface,stage:'not_started',status:'published',
    createdAt:'2026-12-1'+(base/100000%10)+'T09:00:00Z',about,envelope:budget*1000,estimate:[0,0],stages:[],gallery:[],deadline,start,
    lots:lots.map(([slug,lot,scope,amount])=>({slug,title:lot,scope,budget:amount,start,offers:[]}))})),
  {base:1300000,title:'Clinique dentaire · Sfax',place:'Sfax',client:'Dr Amira',type:'renovation',surface:120,stage:'not_started',status:'published',createdAt:'2026-11-03T09:00:00Z',
    about:'Rénovation des salles de soins et de l’accueil.',envelope:null,estimate:[0,0],stages:[],gallery:[],closed:true,
    lots:[{slug:'sol',title:'Sols des salles de soins',scope:'Grès pleine masse sur 120 m²',budget:15000,start:'2026-12-14',winner:'Carthage Carrelage',offers:[[artisan,15900,12,'Fourniture et pose sur 120 m²',''],['Carthage Carrelage',14700,14,'Fourniture et pose sur 120 m²','']]}]},
];
export const projectIdOf = (s:Site) => s.projectId ?? key(s.base+1);
export const publicationIdOf = (s:Site) => s.publicationId ?? key(s.base+5);
export const siteById = (id:unknown) => sites.find(s=>projectIdOf(s)===id);
export const at = (s:Site,slug:string) => s.base+ids(slug);
