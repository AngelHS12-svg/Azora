import { createCloudAPI } from '../cloud-api.js';
let api;
export default {
  async fetch(request) {
    try {api||=createCloudAPI();return await api.fetch(request);}
    catch {return Response.json({error:'El servidor está terminando su configuración. Intenta de nuevo más tarde.'},{status:503,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});}
  },
};
