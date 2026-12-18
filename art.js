const iconPaths={
 pulse:'<path d="M2 12h5l3-9 4 18 3-9h5"/>',
 pause:'<path d="M8 5v14M16 5v14" stroke-width="3"/>',
 play:'<path d="m6 4 13 8-13 8z"/>',
 history:'<path d="M3 5v5h5M3.3 10a9 9 0 1 1 1 7M12 7v5l4 2"/>',
 sound:'<path d="M3 9v6h4l5 4V5L7 9zM16 8q4 4 0 8M19 5q7 7 0 14"/>',
 muted:'<path d="M3 9v6h4l5 4V5L7 9zM16 10l5 5M16 15l5-5"/>',
 bolt:'<path d="M13.5 2 4 14h7l-.5 8L20 10h-7z"/>',
 uptrend:'<path d="m2 17 7-7 4 4 9-9m-7 0h7v7"/>',
 downtrend:'<path d="m2 7 7 7 4-4 9 9m-7 0h7v-7"/>',
 radar:'<circle cx="12" cy="12" r="9.5"/><path d="M17.5 11a5.6 5.6 0 1 1-4.6-4.5M12 12l8-8"/><circle cx="12" cy="12" r="1"/>',
 bookmark:'<path d="M5.3 5a2 2 0 0 1 2-2h9.4a2 2 0 0 1 2 2v16l-6.7-4.5L5.3 21z"/>',
 book:'<path d="M12 6Q8 3 2 4.5v14Q8 17 12 20q4-3 10-1.5v-14Q16 3 12 6v14"/>',
 calendar:'<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M7 3v4m10-4v4M3 10h18"/>',
 refresh:'<path d="M20.5 4.5v5h-5M3.5 19.5v-5h5M4 9a8.5 8.5 0 0 1 16.4.5M20 15a8.5 8.5 0 0 1-16.4-.5"/>',
 settings:'<path d="M3 7h4m4 0h10M3 17h10m4 0h4"/><circle cx="9" cy="7" r="2.5"/><circle cx="15" cy="17" r="2.5"/>',
 search:'<circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5"/>',
 download:'<path d="M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
 down:'<path d="m6 9 6 6 6-6"/>',right:'<path d="m9 6 6 6-6 6"/>',left:'<path d="m15 6-6 6 6 6"/>',
 close:'<path d="m6 6 12 12M6 18 18 6"/>',check:'<path d="m4 12 5 5 11-11"/>',
 arrow:'<path d="M5 12h14m-6-6 6 6-6 6"/>',
 star:'<path d="m12 2 3.1 6.4 7 .99-5.06 4.95L18.2 21.4 12 18l-6.2 3.4 1.16-7.06L1.9 9.4l7-.99z"/>',
 sort:'<path stroke="none" fill="currentColor" d="m12 3 5.5 7h-11zM12 21l5.5-7h-11z"/>'
};
function icon(key,size=18){
 return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[key]}</svg>`;
}
function illustration(i){
 const [light,mid,deep,dark]=[
  ['#d5eeff','#7abaff','#4286fb','#2455df'],
  ['#f5e6ff','#c09bff','#9a65f6','#6e3de1'],
  ['#c8fffb','#69e3d6','#12b9b0','#008993'],
  ['#fff0cd','#ffc177','#ff8646','#ef5528']][i];
 const id=n=>'art'+i+n, ref=n=>'url(#'+id(n)+')';
 function gradient(n,colors,x='0%',y='100%'){
  return `<linearGradient id="${id(n)}" x2="${x}" y2="${y}">${colors.map((color,k)=>`<stop offset="${k/(colors.length-1)}" stop-color="${color}"/>`).join('')}</linearGradient>`;
 }
 const defs=gradient('a',[light,mid,deep],'40%')+gradient('b',[mid,deep,dark],'30%')+gradient('edge',[mid,light,mid,deep,dark,deep],'100%','0%')+gradient('cap',['#fff',light,mid],'85%')+gradient('white',['#fff','#fff',light,mid],'100%','15%')+gradient('beam',[deep,mid,light],'0%')+
 `<radialGradient id="${id('sphere')}" cx=".28" cy=".18" r=".87"><stop stop-color="${light}"/><stop offset=".42" stop-color="${mid}"/><stop offset=".83" stop-color="${deep}"/><stop offset="1" stop-color="${dark}"/></radialGradient>
 <filter id="${id('blur')}" x="-50%" y="-150%" width="200%" height="400%"><feGaussianBlur stdDeviation="4"/></filter>`;
 const spark=(x,y,r)=>`<path d="M0 -8Q1 -1 7 0Q1 1 0 8Q-1 1 -7 0Q-1 -1 0 -8" transform="translate(${x} ${y}) scale(${r})" fill="${mid}"/>`;
 const shadow=`<ellipse cx="85" cy="119" rx="50" ry="7" opacity=".22" fill="${deep}" filter="${ref('blur')}"/>`;
 const bar=(x,y,h)=>`<g transform="translate(${x},${y})" stroke="#fff" stroke-opacity=".42" stroke-width=".85" stroke-linejoin="round">
 <path d="M0 0l14 7v-${h}l-14-7z" fill="${ref('a')}"/>
 <path d="M14 7l14-7v-${h}l-14 7z" fill="${ref('b')}"/>
 <path d="M0 -${h}l14 -7 14 7-14 7z" fill="${ref('cap')}"/></g>`;
 const coin=(x,y)=>`<g transform="translate(${x},${y})">
 <path d="M-29 0v8a29 11 0 0 0 58 0V0z" fill="${ref('edge')}" stroke="${deep}" stroke-width=".6"/>
 <ellipse rx="29" ry="11" fill="${ref('cap')}" stroke="white" stroke-width="1"/>
 <ellipse rx="23" ry="8" fill="${ref('a')}" stroke="${mid}"/>
 </g>`;
 const art=[
 shadow+`<path fill="${mid}" opacity=".38" d="M21 101 98 65l45 21-78 39z"/>`+bar(102,83,53)+bar(75,96,41)+bar(48,109,26)+
 `<path d="M32 70 65 42 80 47 107 21" fill="none" stroke="${ref('b')}" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M91 18 116 13 110 38Z" fill="${deep}" stroke="${deep}" stroke-width="2.6" stroke-linejoin="round"/>`+spark(42,31,.85)+spark(138,46,.55),
 shadow+[91,81,71,61,51].map(y=>coin(65,y)).join('')+[104,94,84].map(y=>coin(99,y)).join('')+
 `<g transform="translate(108 54) rotate(21)"><ellipse cx="5" cy="1" rx="26" ry="32" fill="${ref('b')}"/><ellipse rx="26" ry="32" fill="${ref('a')}" stroke="#fff" stroke-width="1.5"/><ellipse rx="21" ry="26" stroke="${light}" stroke-width="2" fill="${ref('b')}"/><path d="M8-9C2-16-10-12-8-5S11-2 8 6C7 13-5 14-9 9M0-17V17" fill="none" stroke="white" stroke-width="4" stroke-linecap="round"/></g>`+spark(46,23,.9)+spark(141,81,.7),
 shadow+`<g transform="translate(84 68) rotate(19)">
 <circle r="46" fill="${ref('sphere')}"/><g stroke="white" stroke-width="1.5" stroke-opacity=".66" fill="none"><circle r="45.5"/><ellipse rx="23" ry="45.5"/><path d="M0-46V46M-46 0Q0 17 46 0M-39-24Q0-9 39-24M-37 27Q0 40 37 27"/></g></g>
 <path d="M42 62C-1 101 37 114 99 88Q140 71 144 47" fill="none" stroke="#fff" stroke-width="9"/>
 <path d="M41 58C-1 97 37 110 99 84Q140 67 144 43" fill="none" stroke="${ref('b')}" stroke-width="6" stroke-linecap="round"/>
 <path d="M130 50 145 32 153 53Z" fill="${deep}" stroke="${deep}" stroke-linejoin="round" stroke-width="2"/>`+spark(30,35,.85)+spark(136,99,.65),
 shadow+`<g transform="translate(89 65) rotate(39)">
 <path d="M-12 33Q-21 49 0 78Q21 49 12 33" fill="${ref('beam')}"/>
 <path d="M-6 33Q-12 48 0 60Q12 48 6 33" fill="#fff6bb"/>
 <path d="M-18 1Q-40 14-32 44L-14 29H14L32 44Q40 14 18 1" fill="${ref('b')}"/>
 <path d="M-13 39Q-26 11-18-24Q-12-46 0-60Q12-46 18-24Q26 11 13 39Z" fill="${ref('white')}" stroke="#fff" stroke-width="1.3"/>
 <path d="M-18-24Q-13-44 0-60Q13-44 18-24Q0-17-18-24" fill="${ref('edge')}"/>
 <path d="M-16 29Q0 34 16 29L12 40Q0 44-12 40Z" fill="${ref('edge')}"/>
 <circle r="12" stroke="white" stroke-width="3" fill="${ref('b')}"/><circle r="8.5" fill="${ref('sphere')}"/><ellipse cx="-3" cy="-3" rx="3.5" ry="2" fill="white" opacity=".8"/>
 </g>
 <path d="m39 83-19 22m57 1-13 16" stroke="${mid}" stroke-width="3" stroke-linecap="round"/>`+spark(51,33,1)+spark(134,87,.8)
 ];
 return `<svg class="art" aria-hidden="true" viewBox="0 0 166 140"><defs>${defs}</defs>${art[i]}</svg>`;
}
