import sharp from 'sharp';
import { createWebProfessionalsApi } from '../../../../../dao-backend/src/server/runtime';

export const dynamic = 'force-dynamic';

// Oriente, réduit puis réencode : le fichier envoyé ne contient plus aucune métadonnée (position GPS, appareil, date).
const clean = async (bytes: Uint8Array, width: number) => new Uint8Array(await sharp(bytes, { limitInputPixels: 80_000_000 }).rotate().resize({ width, withoutEnlargement: true }).webp({ quality: 78 }).toBuffer());

export async function GET(request: Request) { return createWebProfessionalsApi(clean)(request); }
