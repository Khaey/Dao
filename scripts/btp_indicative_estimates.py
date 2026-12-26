"""Estimations indicatives D.A.O. du simulateur (#836) : calcul reproductible, en dinars.

Prix unitaires moyens HT fournis et posés x quantités moyennes par m² couvert, puis TVA et fourchette.
Hypothèses D.A.O., ni relevé de marché ni devis.
HISTORIQUE : méthode des prix de départ du 26/12/2026. Depuis, les prix se changent dans Admin › Référentiel › Ouvrages
(liste unique en base) et les quantités du simulateur dans dao-backend/src/simulator/dao-estimates.ts.
Usage : python3 scripts/btp_indicative_estimates.py
"""
VAT = 1.19
SITE = 1.07  # installation de chantier et imprévus
TIERS = ('standard', 'confort', 'premium')
# DT HT : m³ (terrassement, fondations, structure), m², pièce (porte), point (électricité).
PU = dict(earth=22, foundation=750, structure=1075, wall=50, plaster=20, facade=30, paint=14, screed=22,
          tiling=75, waterproof=47, aluminium=500, door=650, electric=60)


def spread(value, step, margin=.15):
    return tuple(int(round(value * (1 + sign * margin) / step) * step) for sign in (-1, 1))


def unit_costs():
    """Coût moyen HT par code de barème (m², mètre linéaire pour les clôtures, forfait par pièce)."""
    p, out = PU, {}

    def tiers(prefix, shell, finishes, factors, extra=1.0):
        for tier, factor in zip(TIERS, factors):
            out[f'{prefix}.{tier}'] = (shell + finishes * factor) * SITE * extra

    # Immeuble. Forfaits par m² : tableaux 15, plomberie 75, ascenseur et communs 55, ferronnerie 15, cuisine 25, VRD 25.
    shell = .21 * p['structure'] + .045 * p['foundation'] + .15 * p['earth'] + 1.1 * p['wall']
    finishes = (2.4 * p['plaster'] + .7 * p['facade'] + 3.2 * p['paint'] + .9 * p['screed'] + 1.15 * p['tiling']
                + .25 * p['waterproof'] + .13 * p['aluminium'] + .07 * p['door'] + .55 * p['electric'] + 210)
    tiers('building.housing', shell, finishes, (1, 1.35, 2))
    tiers('building.commercial', shell, finishes - 135, (1, 1.35, 2))  # moins de cloisons, sanitaires et cuisines
    tiers('building.office', shell, finishes + 120, (1, 1.35, 2))      # climatisation, faux plafonds et réseaux
    for tier in TIERS:
        out[f'building.mixed.{tier}'] = (.6 * out[f'building.housing.{tier}'] + .2 * out[f'building.commercial.{tier}']
                                         + .2 * out[f'building.office.{tier}'])
    # Par m² d'emprise : fouille 3,5 m³ à 30, structure, étanchéité, réseaux 90, soutènement 100.
    basement = 3.5 * 30 + .42 * p['structure'] + 1.2 * 55 + 90 + 100
    out['building.basement.park'] = basement * SITE
    out['building.basement.full'] = (basement + 200) * SITE
    tiers('other.extension', shell + 10, finishes - 55, (1, 1.35, 2), 1.15)  # petit chantier : +15 %
    # Par m² de bassin : béton ou coque, fouille, revêtement, filtration 190, abords.
    out['other.pool.concrete'] = (.75 * 1100 + 2.2 * 30 + 2.2 * 90 + 190 + 90) * 1.10
    out['other.pool.shell'] = (900 + 2.2 * 30 + .2 * 900 + 40 + 190 + 100) * 1.05
    # Métal : 28 kg d'acier à 7,5 DT posé, couverture, plots, dallage. Béton : bâtiment fermé, portes et réseaux.
    out['other.hangar.metal'] = (28 * 7.5 + 45 + .06 * p['foundation'] + 60) * 1.05
    out['other.hangar.precast'] = (240 + 50 + 60 + 60 + 60 + 20 + 150) * SITE
    # Par mètre linéaire, hors portail et fondations neuves ; parement décoratif d'une face à 60 DT/m².
    for height, metres, mesh in (('low', 1.2, 40), ('medium', 2, 57), ('tall', 2.5, 72)):
        wall = metres * (p['wall'] + 2 * 22 + 25) + 12
        out[f'other.fence_mesh.{height}'] = mesh
        out[f'other.fence_wall.{height}'] = wall
        out[f'other.fence_stone.{height}'] = wall + 60 * metres
    # Maison individuelle. Forfaits par m² : tableau 20, plomberie 85, ferronnerie 30.
    tiers('construction.house',
          .24 * p['structure'] + .12 * p['foundation'] + .45 * p['earth'] + 1.5 * p['wall'],
          2.2 * p['plaster'] + 1.3 * p['facade'] + 3.5 * p['paint'] + p['screed'] + 1.1 * p['tiling'] + .6 * p['waterproof']
          + .16 * p['aluminium'] + .06 * p['door'] + .7 * p['electric'] + 135, (1, 1.35, 2.3))
    # Rénovation légère : peinture 51, sols 110, électricité 45, plomberie 40, réparations 30, évacuation 15.
    light = 51 + 110 + 45 + 40 + 30 + 15
    # Complète : + enduits 40, cloisons 60, réseaux refaits 120, sanitaires 90, fenêtres 65, portes 50, plafonds 35, démolition 45.
    full = light + 40 + 60 + 120 + 90 + 65 + 50 + 35 + 45
    out['renovation.apartment.refresh'] = light * 1.15
    out['renovation.apartment.full'] = full * 1.2
    out['renovation.house.refresh'] = (light + 50) * 1.15          # façade et toiture
    out['renovation.house.full'] = (full + 58 + 30 + 80) * 1.2     # façade, toiture, reprises de structure
    # Salle de bains de 5 m² : dépose, plomberie, étanchéité, faïence, appareils, électricité, plafond, porte.
    out['renovation.bathroom'] = (500 + 900 + 300 + 25 * 85 + 2200 + 350 + 350 + 650) * 1.10
    # Cuisine de 4 m linéaires : meubles, plan, plomberie, électricité, carrelage, peinture, dépose. Hors électroménager.
    out['renovation.kitchen'] = (4000 + 1200 + 600 + 600 + 1000 + 300 + 400) * 1.10
    out['renovation.facade'] = (15 + 18 + 8) * 1.10
    return out


def public_range(code, cost):
    """Fourchette TTC affichée : ±15 % (±20 % façade, ±25 % forfaits par pièce)."""
    if 'fence' in code: return spread(cost * VAT, 5)
    if code.endswith('facade'): return spread(cost * VAT, 5, .20)
    if code.endswith(('bathroom', 'kitchen')): return spread(cost * VAT, 250, .25)
    return spread(cost * VAT, 10 if code.endswith('refresh') else 25)


if __name__ == '__main__':
    for code, cost in unit_costs().items():
        low, high = public_range(code, cost)
        print(f'{code};{round(cost)};{low};{high}')
