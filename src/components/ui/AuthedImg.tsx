import type React from 'react';
import { useAuthedUrl } from '../../api/authedMedia.js';

/** An `<img>` of a daemon route (crew#2216): auth off it is a plain image; on a team daemon it shows the file fetched
 *  with the page's bearer (a plain `<img src>` carries no header and would 401). Nothing shows until the file is in. */
export function AuthedImg({ src, ...rest }: { src: string } & Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'>): React.ReactElement | null {
  const shown = useAuthedUrl(src);
  return shown === undefined ? null : <img src={shown} {...rest} />;
}
