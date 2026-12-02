const { scorePair, isWord, suggest } = require('./lexical');
const { randomInt } = require('node:crypto');
const UNLOCK = 95;
const MAX_CLUES = 20;
const bank = Object.fromEntries(Object.entries({
 piano:'music song lesson concert bench black white pedal keys pianist',
 volcano:'rock island heat smoke mountain ash fire eruption molten lava',
 library:'quiet room card desk shelves reading borrow return librarian books',
 compass:'travel lost walk map path direction magnet needle south north',
 penguin:'bird snow cold wing swim fish ice black white waddling',
 bicycle:'road park seat chain ride helmet wheels bell pedal bike',
 rainbow:'sky light arc storm sun colors red purple rain colorful',
 telescope:'night sky far moon planets stars zoom lens space stargazing',
 chocolate:'sweet milk dark dessert candy cake wrapper bar cocoa fudge',
 lighthouse:'water shore light ocean rocks ships coast beam tower beacon',
 apple:'fruit tree snack red green seeds slice juice pie orchard',
 banana:'fruit snack soft sweet bunch smoothie yellow monkey curved peel',
 orange:'fruit round sweet slice tree peel breakfast drink juice citrus',
 bread:'food warm slice breakfast butter flour oven loaf toast sandwich',
 pizza:'dinner round hot box slice sauce cheese crust oven pepperoni',
 popcorn:'snack bowl hot butter salt movie bag corn crunchy popping',
 spoon:'table drawer dinner metal handle scoop soup cereal stir utensil',
 toothbrush:'bathroom water sink morning night clean bristles paste brush teeth',
 pillow:'soft cloth white clean bed head sleep cover cushion fluffy',
 umbrella:'outside walk bag cover handle open shade storm rain waterproof',
 shoes:'outside pair floor walk feet socks heels soles sneakers laces',
 backpack:'carry trip walk straps shoulders pocket bag books school zipper',
 clock:'wall room numbers hands count minute second hour tick time',
 camera:'trip box button memory light flash lens smile picture photo',
 phone:'pocket hand battery screen tap talk text ring mobile call',
 pencil:'desk hand school paper wood write draw sharpen eraser graphite',
 scissors:'school desk metal fingers craft paper sharp blades snip cut',
 window:'room house wall frame open curtains glass view daylight pane',
 key:'small metal pocket ring carry turn door open unlock lock',
 beach:'day heat walk holiday sun waves shells swim sea sand',
 river:'outside bank fish bridge water boat flow rocks stream current',
 cloud:'weather white gray soft wind above shape sky storm fluffy',
 snow:'outside cold coat winter white fall flakes ice sled snowman',
 tree:'outside park green tall wood roots branches leaves trunk bark',
 flower:'garden spring plant water pretty stem petals bloom vase rose',
 butterfly:'garden plant bright small fly wings colors insect flutter caterpillar',
 elephant:'animal big gray ears legs zoo herd heavy tusks trunk',
 giraffe:'animal zoo grass brown yellow legs leaves tall spots neck',
 rabbit:'animal small soft garden white ears jump hop bunny carrot',
 turtle:'animal green water pond beach eggs crawl slow reptile shell',
 cat:'pet small soft tail ears whiskers mouse fur purr kitten',
 dog:'pet walk park ball tail paws fetch leash bark puppy',
}).map(([answer, words]) => [answer, words.toLowerCase().split(' ').map((word,i) => ({word, score:[32,47,62,77,88,89,90,91,92,UNLOCK][i]}))]));
const words = Object.keys(bank);
const version = 'lexical-playtest-1';
function sample(items,n) {const pool=[...items]; return Array.from({length:n},()=>pool.splice(randomInt(pool.length),1)[0]);}
function requireRule(ok,message) {if(!ok) throw new Error(message);}
const normalize = input => typeof input==='string' ? input.trim().toLowerCase() : '';
function points(m) {return Math.max(1,5-m.turn);}
function round(m) {
 m.turn=0; m.clues=[]; m.guesses=[]; m.answer=null; m.result=null;
 const solo=m.mode==='solo';
 if(!m.deck.length) m.deck=sample(words,words.length);
 m.options=solo?[]:m.deck.splice(0,3);
 m.phase='select';
 if(solo) {
  m.answer=m.deck.pop();
  publish(m, bank[m.answer][0]);
 }
}
function match(mode,deck=[]) {
 const m={mode,round:1,giver:randomInt(2),scores:[0,0],deck,history:[],votes:[],version};
 round(m); return m;
}
function publish(m, entry) {
 m.clues.push(entry);
 if(entry.score>=UNLOCK) m.phase='guess';
 else if(m.clues.length===MAX_CLUES) finish(m,false);
 else {m.phase='clue'; m.turn++;}
}
function gameClue(m) {
 const clue=bank[m.answer].find(c=>!m.clues.some(p=>p.word===c.word));
 requireRule(clue,'No game clue available.'); publish(m,clue);
}
function finish(m,correct) {
 const award=correct?points(m):m.mode==='solo'?0:3;
 const winner=m.mode==='solo'?0:correct?1-m.giver:m.giver;
 m.scores[winner]+=award;
 m.result={answer:m.answer,correct,award,winner}; m.history.push({...m.result,round:m.round,giver:m.giver,clues:m.clues.map(c=>({word:c.word,score:c.score}))}); m.phase='result';
}
function variants(w) {return [w];}
function blocked(w) {return [...variants(w),w+'s',w+'es',...(w.endsWith('y')?[w.slice(0,-1)+'ies']:[])];}
function action(m,who,type,value) {
 const solo=m.mode==='solo';
 if(type==='next') {
  requireRule(m.phase==='result','The round is still in progress.');
  if(solo) return round(m);
  if(m.round===4) {m.phase='final'; return;}
  m.round++; m.giver=1-m.giver; return round(m);
 }
 if(type==='rematch') {
  requireRule(m.phase==='final','Finish the match first.');
  requireRule(!m.votes.includes(who),'Waiting for the other player.');
  if(m.mode==='pass'||m.votes.length) Object.assign(m,match(m.mode,m.deck)); else m.votes.push(who);
  return;
 }
 if(type==='select') {
  requireRule(m.phase==='select'&&who===m.giver,'It is not your turn to pick.');
  requireRule(m.options.includes(value),'Pick one of the three offered words.');
  m.answer=value;m.phase='clue'; return;
 }
 if(solo&&type==='skip'&&m.phase==='clue') return gameClue(m);
 if(type==='clue'||type==='fallback') {
  requireRule(!solo&&m.phase==='clue'&&who===m.giver,'It is not your turn to give a clue.');
  if(type==='fallback') return gameClue(m);
  const word=normalize(value);
  requireRule(/^[a-z]{1,40}$/.test(word),'Enter one English word.');
  requireRule(!blocked(m.answer).includes(word),'That would give away the answer.');
  requireRule(!m.clues.some(c=>c.word===word),'That clue was already used.');
  let score;
  try {
   const known=bank[m.answer].find(c=>c.word===word);
   if(!known && !isWord(word)) {
    // Misspelt clue: offer near matches privately. Never leak the secret answer.
    const hints=suggest(word,3,blocked(m.answer));
    const err=new Error('Enter a recognised English word.');
    if(hints.length) err.suggestions=hints;
    throw err;
   }
   const pair=scorePair(m.answer,word);
   const [strongest, next]=Object.values(pair.components).sort((a,b)=>b-a);
   // ponytail: playtest boost for two strong signals; revisit with human ratings.
   const boost=pair.version==='v2.0.0'&&strongest>=95&&next>=80 ? UNLOCK : 0;
   score=Math.max(known?.score ?? pair.score,boost);
  } catch(e) {
   if(e.message==='Enter a recognised English word.') throw e;
   throw new Error('Could not score that clue. Try again or use a game clue.');
  }
  return publish(m,{word,score});
 }
 requireRule(type==='guess'&&m.phase==='guess'&&(solo||who!==m.giver),'It is not your turn to guess.');
 requireRule(normalize(value)&&value.length<=80,'Enter a guess (up to 80 characters).');
 const correct=variants(m.answer).includes(normalize(value));
 m.guesses.push({text:value,correct});
 finish(m,correct);
}
function view(m,who) {
 const giver=m.mode!=='solo'&&who===m.giver;
 return {mode:m.mode,round:m.round,phase:m.phase,giver:m.giver,turn:m.turn+1,maxClues:MAX_CLUES,unlock:UNLOCK,points:points(m),scores:m.scores,clues:m.clues,guesses:m.guesses,result:m.result,votes:m.votes,version:m.version,
 ...(m.phase==='final'?{history:m.history}:{}),
 ...(giver&&m.phase==='select'?{options:m.options}:{}),...(giver&&m.answer&&['clue','guess'].includes(m.phase)?{secret:m.answer}:{})};
}
module.exports={bank,match,action,view,requireRule};
