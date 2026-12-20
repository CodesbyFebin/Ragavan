import {defineConfig} from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
 // GitHub Pages serves a project site under /<repo>/, so allow a build-time base.
 base:process.env.VITE_BASE||"/",
 plugins:[react()],
 server:{host:"127.0.0.1",strictPort:true,proxy:{"/api":"http://127.0.0.1:8787"}},
 preview:{host:"127.0.0.1",proxy:{"/api":"http://127.0.0.1:8787"}}
});
