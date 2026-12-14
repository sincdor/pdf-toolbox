import { memo, useEffect, useRef, useState } from 'react';
import { pageGeom } from '../lib/geometry';
import { getThumb, retainThumb, thumbKey } from '../lib/render';
import type { PageRef, Sources } from '../lib/types';

export const Thumb = memo(function Thumb({ page, sources }: { page: PageRef; sources: Sources }) {
  const ref = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const g = pageGeom(page, sources);
  const key = thumbKey(page, g.rotation);

  useEffect(() => {
    let alive = true;
    const release = retainThumb(key);
    setUrl(null);
    const io = new IntersectionObserver(([en]) => {
      if (!en.isIntersecting) return;
      io.disconnect();
      getThumb(page, sources).then((u) => alive && setUrl(u)).catch(() => {});
    }, { rootMargin: '600px' });
    io.observe(ref.current!);
    return () => { alive = false; io.disconnect(); release(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const width = page.crop?.w ?? g.width, height = page.crop?.h ?? g.height;
  const landscape = width >= height;
  return (
    <div className="thumb-box">
      <div ref={ref} className="thumb" style={{ aspectRatio: `${width} / ${height}`, [landscape ? 'width' : 'height']: '100%' }}>
        {url && <img src={url} alt="" draggable={false} />}
      </div>
    </div>
  );
});
