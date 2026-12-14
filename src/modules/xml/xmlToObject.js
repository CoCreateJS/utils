const name = /^[\p{L}_:][\p{L}\p{N}\p{M}_.:\-\u00b7]*$/u;
const validChar = n => n === 9 || n === 10 || n === 13 || n >= 32 && n <= 0xd7ff || n >= 0xe000 && n <= 0xfffd || n >= 0x10000 && n <= 0x10ffff;
export function decodeXml(text) {
    return text.replace(/&([^;]*);|&/g, (_, entity) => {
        const predefined = {amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"};
        if (Object.hasOwn(predefined, entity)) return predefined[entity];
        const n = /^#x[\da-f]+$/i.test(entity) ? parseInt(entity.slice(2),16) : /^#\d+$/.test(entity) ? Number(entity.slice(1)) : NaN;
        if (!validChar(n)) throw new SyntaxError('Invalid XML entity');
        return String.fromCodePoint(n);
    });
}
export function xmlToObject(xml, {ordered=false,maxDepth=256,maxLength=10000000}={}) {
    if (typeof xml !== 'string' || xml.length > maxLength) throw new TypeError('Invalid XML input');
    xml = xml.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
    for (const c of xml) if (!validChar(c.codePointAt(0))) throw new SyntaxError('Invalid XML character');
    const stack=[], roots=[];
    const fail=()=>{throw new SyntaxError('Malformed or unsupported XML');};
    const addText=t=>{if(stack.length) stack.at(-1).children.push(t); else if(t.trim()) fail();};
    let i=0;
    while(i<xml.length){
        if(xml[i]!=='<'){let end=xml.indexOf('<',i); if(end<0) end=xml.length; const t=xml.slice(i,end); if(t.includes(']]>')) fail(); addText(decodeXml(t)); i=end; continue;}
        if(xml.startsWith('<!--',i)){const end=xml.indexOf('-->',i+4); if(end<0||xml.slice(i+4,end).includes('--')) fail(); i=end+3; continue;}
        if(xml.startsWith('<![CDATA[',i)){const end=xml.indexOf(']]>',i+9); if(end<0||!stack.length) fail(); addText(xml.slice(i+9,end)); i=end+3; continue;}
        if(xml.startsWith('<?',i)){const end=xml.indexOf('?>',i+2); if(end<0) fail(); i=end+2; continue;}
        if(xml.startsWith('<!',i)) fail();
        let end=i+1, quote='';
        for(;end<xml.length;end++){const c=xml[end]; if(quote){if(c===quote) quote='';}else if(c==='"'||c==="'") quote=c; else if(c==='>') break; else if(c==='<') fail();}
        if(end===xml.length) fail();
        let tag=xml.slice(i+1,end); i=end+1;
        if(tag.startsWith('/')){if(!stack.length||stack.pop().name!==tag.slice(1).trimEnd()) fail(); continue;}
        const self=tag.endsWith('/'); if(self) tag=tag.slice(0,-1);
        const match=/^([^\s]+)([\s\S]*)$/.exec(tag); if(!match||!name.test(match[1])) fail();
        const node={name:match[1],attributes:Object.create(null),children:[]};
        let rest=match[2];
        while(rest.trim()){const a=/^\s+([^\s=]+)\s*=\s*(["'])([\s\S]*?)\2/.exec(rest); if(!a||!name.test(a[1])||Object.hasOwn(node.attributes,a[1])||a[3].includes('<')) fail(); node.attributes[a[1]]=decodeXml(a[3].replace(/[\t\n]/g,' ')); rest=rest.slice(a[0].length);}
        if(stack.length>=maxDepth) fail();
        (stack.length?stack.at(-1).children:roots).push(node); if(!self) stack.push(node);
    }
    if(stack.length||roots.length!==1) fail();
    if(ordered) return roots[0];
    function compact(node){const out=Object.create(null); const text=node.children.filter(c=>typeof c==='string').join(''); const elements=node.children.filter(c=>typeof c!=='string'); const attrs=Object.keys(node.attributes).length; if(!attrs&&!elements.length) return text; if(attrs) out.$attributes=node.attributes; if(text.trim()||!elements.length&&text) out.$text=text; for(const child of elements){const v=compact(child); if(!Object.hasOwn(out,child.name)) out[child.name]=v; else if(Array.isArray(out[child.name])) out[child.name].push(v); else out[child.name]=[out[child.name],v];} return out;}
    return {[roots[0].name]:compact(roots[0])};
}
