const name = /^[\p{L}_:][\p{L}\p{N}\p{M}_.:\-\u00b7]*$/u;
function escape(value, attribute=false){const s=String(value); for(const c of s){const n=c.codePointAt(0); if(!(n===9||n===10||n===13||n>=32&&n<=0xd7ff||n>=0xe000&&n<=0xfffd||n>=0x10000&&n<=0x10ffff)) throw new TypeError('Invalid XML character');} if (!s) return ''; return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\r/g,'&#13;').replace(attribute?/"/g:/$^/g,'&quot;').replace(attribute?/\n/g:/$^/g,'&#10;').replace(attribute?/\t/g:/$^/g,'&#9;');}
export function objectToXml(object,{ordered=false,maxDepth=256}={}){
    function element(key,value,depth){if(!name.test(key)||depth>maxDepth) throw new TypeError('Invalid XML element'); let attrs='',body=''; const obj=value!==null&&typeof value==='object'; const attributes=obj?(ordered?value.attributes:value.$attributes):null;
        if(attributes) for(const [k,v] of Object.entries(attributes)){if(!name.test(k)) throw new TypeError('Invalid XML attribute'); attrs+=' '+k+'="'+escape(v,true)+'"';}
        if(ordered){if(!obj||!Array.isArray(value.children)) throw new TypeError('Invalid ordered XML node'); for(const c of value.children) body+=typeof c==='string'?escape(c):element(c.name,c,depth+1);}
        else if(obj){if(Object.hasOwn(value,'$text')) body+=escape(value.$text); for(const [k,v] of Object.entries(value)){if(k==='$text'||k==='$attributes') continue; for(const item of Array.isArray(v)?v:[v]) body+=element(k,item,depth+1);}}
        else if(value!=null) body=escape(value);
        return body?'<'+key+attrs+'>'+body+'</'+key+'>':'<'+key+attrs+'/>';
    }
    if(ordered) return element(object.name,object,1);
    const keys=Object.keys(object); if(keys.length!==1||Array.isArray(object[keys[0]])) throw new TypeError('XML requires one root'); return element(keys[0],object[keys[0]],1);
}
