import { renderToString } from 'react-dom/server';
import { App, langTag, shopHandles } from './App';
import site from './site.json';

export { langTag, shopHandles, site };
export const render = (path: string) => renderToString(<App path={path} />);
