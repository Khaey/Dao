'use client';
import { useEffect, useState } from 'react';
import { supabaseBrowser } from '../../lib/supabase-browser';

// Miniature d'une preuve image : URL signée obtenue par la route existante /api/documents/download (mêmes droits d'accès que le téléchargement).
export default function ProofThumb({ documentId, mime, name }: { documentId: string; mime: string; name: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const isImage = mime.startsWith('image/');
  useEffect(() => {
    if (!isImage) return;
    let live = true;
    (async () => {
      try {
        const { data } = await supabaseBrowser().auth.getSession();
        if (!data.session) return;
        const response = await fetch('/api/documents/download', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session.access_token}` }, body: JSON.stringify({ document_id: documentId }) });
        const body = await response.json().catch(() => null);
        if (live && response.ok && typeof body?.data === 'string') setUrl(body.data);
      } catch { /* miniature facultative : le nom et le niveau restent affichés */ }
    })();
    return () => { live = false; };
  }, [documentId, isImage]);
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img src={url} alt={name} loading="lazy" decoding="async" className="block h-[100px] w-full object-cover sm:h-[130px]" /> : <div className="flex h-[100px] w-full items-center justify-center bg-sand text-xs font-semibold text-black/50 sm:h-[130px]" aria-hidden="true">{isImage ? '…' : 'Document'}</div>;
}
