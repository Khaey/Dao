"""Prix estimés D.A.O. par ouvrage (#836) : comparaison Maroc / France -> Tunisie, calcul reproductible.

Aucune source publique tunisienne ne donne de prix par ouvrage. Méthode retenue par Ahmed (26/12/2026) :
1. relever un ordre de grandeur au Maroc (niveau de vie proche) et en France ;
2. mesurer l'écart sur les ouvrages dont D.A.O. estime déjà le prix tunisien (PU de btp_indicative_estimates) ;
3. appliquer cet écart aux autres ouvrages.
Ce sont des ESTIMATIONS HT, fournies et posées, ni relevées sur le marché tunisien ni vérifiées.
Usage : python3 scripts/btp_work_estimates.py [--sql]
"""
import sys
from statistics import median

from btp_indicative_estimates import PU

EUR_TND = 3.3135    # Banque centrale de Tunisie, cours moyen du 23/12/2026
EUR_MAD = 10.9962   # Bank Al-Maghrib, cours moyen du 23/12/2026
MAD_TND = EUR_TND / EUR_MAD

# clé: (ouvrage, unité, Maroc DH, France EUR HT, prix D.A.O. déjà utilisé par le simulateur, précision)
# Maroc = pose relevée + fourniture relevée quand la source ne donne que la pose. None = pas de relevé.
WORKS = {
    # Ouvrages du référentiel TN-2026.3
    'earthworks': ('Fouilles et terrassement', 'm3', (110, 170), (25, 55), PU['earth'], 'Terrain ordinaire, évacuation proche'),
    'foundations': ('Fondations en béton armé', 'm3', None, None, PU['foundation'], 'Béton, acier et coffrage compris'),
    'structure': ('Ossature et planchers en béton armé', 'm3', None, None, PU['structure'], 'Béton, acier et coffrage compris'),
    'masonry': ('Maçonnerie et cloisons', 'm2', (175, 255), (45, 110), PU['wall'], 'Brique ou bloc, sans enduit'),
    'waterproofing': ('Étanchéité', 'm2', (120, 250), (40, 90), PU['waterproof'], 'Membrane bitumineuse, sans isolation'),
    'roof_waterproofing_surface': ('Étanchéité de toiture ou terrasse', 'm2', (120, 250), (40, 90), PU['waterproof'], 'Membrane bitumineuse, sans isolation'),
    'tiling': ('Carrelage et faïence', 'm2', (160, 330), (50, 120), PU['tiling'], 'Carrelage courant, pose et colle comprises'),
    'painting': ('Préparation et peinture', 'm2', (50, 110), (18, 32), PU['paint'], 'Support sain, deux couches'),
    'facade_render': ('Enduit de façade', 'm2', (130, 195), (30, 80), PU['facade'], 'Enduit ciment, échafaudage simple'),
    'floor_screed_surface': ('Chape', 'm2', (70, 110), (20, 60), PU['screed'], 'Environ 5 cm'),
    'electrical_point_count': ('Point électrique', 'unit', (150, 320), (60, 150), PU['electric'], 'Prise, interrupteur ou point lumineux, câblage compris'),
    'electrical_network': ('Tableau, circuits et appareillage', 'unit', (150, 320), (60, 150), PU['electric'], 'Par point électrique, et non par logement'),
    'external_joinery': ('Menuiserie extérieure', 'unit', (1800, 2700), None, 1.5 * PU['aluminium'], 'Fenêtre en aluminium d’environ 1,5 m²'),
    'opening_count': ('Porte ou fenêtre', 'unit', (1800, 2700), (500, 1300), (PU['door'] + 1.5 * PU['aluminium']) / 2, 'Porte intérieure ou fenêtre d’environ 1,5 m²'),
    'external_insulation': ('Isolation extérieure', 'm2', (300, 450), (100, 200), None, 'Isolant et enduit de finition'),
    'water_network': ('Réseaux d’eau et d’évacuation', 'm', None, None, 35, 'Tube courant, pose et raccords compris'),
    'verified_pipe_route': ('Canalisation', 'm', None, None, 35, 'Tube courant, pose et raccords compris'),
    'bathroom_equipment': ('Équipement sanitaire', 'unit', (1250, 4500), (400, 1000), None, 'Un appareil courant (WC, lavabo ou douche), robinetterie comprise'),
    'sanitary_fixture_count': ('Équipement sanitaire', 'unit', (1250, 4500), (400, 1000), None, 'Un appareil courant (WC, lavabo ou douche), robinetterie comprise'),
    'demolition_surface': ('Dépose ou démolition', 'm2', None, None, 18, 'Cloison ou revêtement, évacuation comprise'),
    'terrace': ('Terrasse extérieure', 'm2', None, None, 130, 'Dallage en béton et carrelage'),
    'garden': ('Aménagement du jardin', 'm2', None, None, 25, 'Terre végétale, gazon et plantations simples'),
    'garage': ('Garage', 'unit', None, None, 16000, 'Une voiture, environ 18 m², porte comprise'),
    'pool': ('Piscine', 'unit', (128000, 176000), None, 48000, 'Bassin en béton de 8 x 4 m, filtration comprise'),
    'kitchen': ('Cuisine et agencement', 'package', None, None, 9800, 'Environ 4 m linéaires, hors électroménager'),
    'architectural_plans': ('Plans architecturaux', 'package', None, None, 7000, 'Maison jusqu’à 200 m², plans et permis, sans suivi du chantier'),
    'soil_study': ('Étude de sol', 'package', None, None, 2500, 'Maison individuelle, deux sondages'),
}
# Dépose sélective et raccordement à l'existant : forfaits sans périmètre définissable, laissés sans prix.

# Ouvrages courants absents du référentiel : à ajouter avec sa prochaine version.
EXTRA = {
    'inner_plaster': ('Enduit intérieur', 'm2', (70, 150), None, PU['plaster'], ''),
    'false_ceiling': ('Faux plafond en plaques de plâtre', 'm2', (180, 350), (65, 80), None, ''),
    'drywall': ('Cloison en plaques de plâtre', 'm2', None, (35, 80), None, ''),
    'zellige': ('Zellige ou marbre', 'm2', (300, 800), None, None, 'Haut de gamme'),
    'floating_floor': ('Sol stratifié ou parquet flottant', 'm2', None, (30, 70), None, ''),
    'solid_floor': ('Parquet massif ou contrecollé', 'm2', None, (60, 140), None, ''),
    'washable_paint': ('Peinture satinée lavable', 'm2', (80, 160), None, None, ''),
    'facade_paint': ('Nettoyage et peinture de façade', 'm2', (60, 120), None, None, ''),
    'attic_insulation': ('Isolation des combles', 'm2', None, (20, 60), None, ''),
    'warm_roof': ('Étanchéité avec isolation', 'm2', (250, 400), (150, 230), None, 'Terrasse accessible'),
    'inner_door': ('Porte intérieure', 'unit', None, (500, 1300), PU['door'], ''),
    'aluminium_m2': ('Fenêtre en aluminium', 'm2', (1200, 1800), None, PU['aluminium'], 'Double vitrage, sans rupture de pont thermique'),
    'aluminium_thermal': ('Fenêtre en aluminium isolante', 'm2', (1800, 3000), None, None, 'Double vitrage, rupture de pont thermique'),
    'wood_window': ('Fenêtre en bois', 'm2', (2200, 4500), None, None, ''),
    'water_point': ('Point d’eau', 'unit', (250, 800), None, None, 'Arrivée ou évacuation'),
    'electric_panel': ('Tableau électrique', 'unit', (2500, 6000), None, None, 'Logement'),
    'split_ac': ('Climatiseur split 12 000 BTU', 'unit', (3500, 8500), None, None, 'Fourni et posé'),
    'wardrobe': ('Placard sur mesure', 'm', (1800, 4500), None, None, 'Par mètre linéaire'),
    'paving': ('Pavé autobloquant', 'm2', (145, 240), None, None, ''),
    'pool_m2': ('Piscine en béton, au m² de bassin', 'm2', (4000, 5500), None, 1505, ''),
    'pool_shell_m2': ('Piscine en coque, au m² de bassin', 'm2', (3000, 4000), None, 1550, ''),
    'roof_tiles': ('Rénovation de toiture', 'm2', None, (80, 250), None, ''),
}


def mid(bounds):
    return sum(bounds) / 2 if bounds else None


# Ouvrages mesurés dans les trois pays : l'écart est la médiane des rapports de prix.
REFERENCE = ('earthworks', 'masonry', 'waterproofing', 'tiling', 'painting', 'facade_render', 'floor_screed_surface',
             'electrical_point_count')
K_MA = median(WORKS[k][4] / (mid(WORKS[k][2]) * MAD_TND) for k in REFERENCE)
K_FR = median(WORKS[k][4] / (mid(WORKS[k][3]) * EUR_TND) for k in REFERENCE)
# Quand la fourniture pèse plus que la pose, l'écart est plus faible : on prend celui du carrelage.
SUPPLY_HEAVY = ('bathroom_equipment', 'sanitary_fixture_count', 'external_joinery', 'opening_count', 'false_ceiling',
                'drywall', 'zellige', 'floating_floor', 'solid_floor', 'inner_door', 'aluminium_m2', 'aluminium_thermal',
                'wood_window', 'split_ac', 'wardrobe', 'electric_panel', 'attic_insulation')
K_MA_SUPPLY = WORKS['tiling'][4] / (mid(WORKS['tiling'][2]) * MAD_TND)
K_FR_SUPPLY = WORKS['tiling'][4] / (mid(WORKS['tiling'][3]) * EUR_TND)


def nice(value):
    step = 1 if value < 100 else 5 if value < 300 else 10 if value < 1000 else 50 if value < 3000 else 500
    return int(round(value / step) * step)


def estimate(key, row):
    """(bas, moyen, haut, via Maroc, via France) en DT HT."""
    _, _, ma, fr, known, _ = row
    k_ma, k_fr = (K_MA_SUPPLY, K_FR_SUPPLY) if key in SUPPLY_HEAVY else (K_MA, K_FR)
    via_ma = mid(ma) * MAD_TND * k_ma if ma else None
    via_fr = mid(fr) * EUR_TND * k_fr if fr else None
    derived = [v for v in (via_ma, via_fr) if v]
    centre = known or sum(derived) / len(derived)
    # ±20 %, élargi jusqu'à ±40 % quand la comparaison entre pays s'écarte du prix retenu.
    low = max(.6 * centre, min([.8 * centre] + derived))
    high = min(1.4 * centre, max([1.2 * centre] + derived))
    return nice(low), nice(centre), nice(high), via_ma, via_fr


if __name__ == '__main__':
    if '--sql' in sys.argv:
        for key, row in WORKS.items():
            low, _, high, *_ = estimate(key, row)
            print(f"    ('btp_work_{key}','{row[1]}',{low * 1000},{high * 1000},'{row[5].replace(chr(39), chr(8217))}'),")
    else:
        print(f'Écart Tunisie / Maroc {K_MA:.2f} ({K_MA_SUPPLY:.2f} si la fourniture domine) ; '
              f'Tunisie / France {K_FR:.2f} ({K_FR_SUPPLY:.2f}) ; 1 DH = {MAD_TND:.4f} DT')
        for group in (WORKS, EXTRA):
            for key, row in group.items():
                low, centre, high, ma, fr = estimate(key, row)
                print(f'{key:28}{row[1]:8}{low:>7}{centre:>7}{high:>7}  MA {ma or 0:8.0f}  FR {fr or 0:8.0f}')
