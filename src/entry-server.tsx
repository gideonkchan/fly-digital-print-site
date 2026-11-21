import { renderToString } from 'react-dom/server';
import { App, langTag } from './App';
import site from './site.json';

export { langTag, site };
export const render = (path: string) => renderToString(<App path={path} />);
