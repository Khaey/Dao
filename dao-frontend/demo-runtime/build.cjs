// Bundle the actual app router pages in an opaque sandbox. No production transport
// or Next router can be reached from this independent, browser-only entry point.
const path = require('node:path');
const fs = require('node:fs');
const adapter = require('next/dist/compiled/webpack/webpack');
adapter.init();
const { webpack } = adapter;
const root = path.resolve(__dirname, '..');
const out = path.join(root,'.demo-build');
const runtime = path.join(__dirname,'router.tsx');
webpack({
  mode:'production', target:'web', entry:path.join(__dirname,'index.jsx'),
  devtool:false, output:{path:out,filename:'runtime.js'},
  resolve:{ extensions:['.tsx','.ts','.js','.jsx'], extensionAlias:{'.js':['.ts','.tsx','.js']},
    alias:{'next/link$':runtime, 'next/navigation$':runtime} },
  module:{rules:[{test:/\.(tsx?|jsx)$/,exclude:/node_modules/,loader:path.join(__dirname,'transpile.cjs')}]},
  plugins:[
    new webpack.DefinePlugin({'window.location.search':'window.__demoSearch','window.location.hash':'window.__demoHash'}),
    // No private plan downloads or PDF workers inside the opaque demo iframe.
    new webpack.NormalModuleReplacementPlugin(/[/]PlanTakeoff$/, path.join(__dirname,'plan-demo.tsx')),
    new webpack.NormalModuleReplacementPlugin(/[/]supabase-browser$/, path.join(__dirname,'data.ts')),
    new webpack.optimize.LimitChunkCountPlugin({maxChunks:1}),
  ],
  optimization:{minimize:false},
},(error,stats)=>{
  if(error) throw error;
  if(stats.hasErrors()) throw new Error(stats.toString({all:false,errors:true}));
  const sources = [...stats.compilation.modules].map(m=>m.resource || '');
  if(sources.some(p=>/lib[/]supabase-browser\.ts|[/]@supabase[/](auth-js|ssr)|app[/]api[/]/.test(p)))
    throw new Error('Production transport in demo bundle');
  fs.writeFileSync(path.join(out,'source.js'), 'export const source = '+JSON.stringify(fs.readFileSync(path.join(out,'runtime.js'),'utf8'))+';');
});
