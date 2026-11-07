/** Provider configuration stays server-side; dashboard gets neutral AI labels. */
export function publicView(value:unknown):unknown {
 if(typeof value==='string')return value.replace(/deepseek(?:-[\w.-]+)?/gi,'AI assistant');
 if(Array.isArray(value))return value.map(publicView);
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).filter(([key])=>!['model','provider','apiKey','api_key'].includes(key)).map(([key,item])=>[key==='deepseekStatus'?'aiStatus':key,typeof item==='string'&&item==='deepseek_analysis'?'ai_analysis':publicView(item)]));
 return value;
}
