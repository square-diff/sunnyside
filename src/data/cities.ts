// Vite's dev server cannot load JSON through a dynamic import with attributes, and Node needs the attributes. A static import suits both.
import db from './cities.json' with { type: 'json' }
export default db
