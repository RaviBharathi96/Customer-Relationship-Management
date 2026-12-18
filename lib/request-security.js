export class RequestRejected extends Error {
  constructor(message,status) {super(message);this.name='RequestRejected';this.status=status;}
}
// Count actual streamed bytes, not just a client-supplied Content-Length.
export async function boundedJson(request,maxBytes=64*1024) {
  const length=request.headers.get('content-length');
  if(length!==null&&(!/^\d+$/.test(length)||Number(length)>maxBytes)) throw new RequestRejected('Request body is too large or invalid.',413);
  if(request.headers.has('content-encoding')&&request.headers.get('content-encoding').toLowerCase()!=='identity') throw new RequestRejected('Encoded request bodies are not supported.',415);
  if(!request.body) throw new RequestRejected('Expected a JSON body.',400);
  const reader=request.body.getReader(),chunks=[];let bytes=0;
  try {
    for(;;) {
      const {value,done}=await reader.read();if(done) break;
      bytes+=value.byteLength;
      if(bytes>maxBytes) {await reader.cancel();throw new RequestRejected('Request body is too large.',413);}
      chunks.push(value);
    }
  } finally {reader.releaseLock();}
  const data=new Uint8Array(bytes);let offset=0;
  for(const chunk of chunks) {data.set(chunk,offset);offset+=chunk.byteLength;}
  try {return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data));}
  catch {throw new RequestRejected('Expected valid UTF-8 JSON.',400);}
}
