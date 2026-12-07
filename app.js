const example = `PROMPT {
  ROLE: "You are a patient biology tutor"
  TASK: "Explain photosynthesis to a curious 12-year-old"
  INPUT: "The learner knows that plants need sunlight"
  OUTPUT: "A short explanation followed by one check-for-understanding question"
  CONSTRAINTS: ["Use a simple analogy", "Keep it under 150 words", "Avoid unexplained jargon"]
}`;
const src = document.querySelector('#src'), status = document.querySelector('#status');
const result = document.querySelector('#result'), tree = document.querySelector('#tree'), trace = document.querySelector('#trace');
const tokenPattern = /\s+|\/\/[^\n]*|PROMPT\b|ROLE\b|TASK\b|INPUT\b|OUTPUT\b|CONSTRAINTS\b|"(?:\\.|[^"\\])*"|[{}\[\]:,]|[A-Za-z_][A-Za-z0-9_-]*|./gy;
function tokenize(text) {
  const tokens = [], errors = []; tokenPattern.lastIndex = 0; let match;
  while ((match = tokenPattern.exec(text))) {
    let value = match[0], pos = match.index;
    if (/^\s+$/.test(value) || value.startsWith('//')) continue;
    let kind;
    if (value.startsWith('"')) {
      if (value.length < 2 || !value.endsWith('"')) { errors.push({pos, message:'Unclosed string. Add a closing double quote.'}); break; }
      kind = 'STRING'; try { value = JSON.parse(value); } catch { errors.push({pos, message:'Invalid escape sequence in string.'}); break; }
    } else if ('{}[]:,'.includes(value) && value.length === 1) kind = value;
    else if (['PROMPT','ROLE','TASK','INPUT','OUTPUT','CONSTRAINTS'].includes(value)) kind = value;
    else if (/^[A-Za-z_]/.test(value)) kind = 'IDENT';
    else { errors.push({pos, message:`Unexpected character “${value}”.`}); continue; }
    tokens.push({kind,value,pos});
  }
  tokens.push({kind:'EOF',value:'EOF',pos:text.length}); return {tokens,errors};
}
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const stopWords = new Set('a an the and or but to of in on for with from by as is are was were be been being this that these those it its you your user ai response answer prompt use using make give provide include should must can will into about over under at after before'.split(' '));
const relatedTerms = [
  ['photosynthesis','plant','plants','sunlight','sunlight','chlorophyll','glucose','leaf','leaves','carbon','dioxide'],
  ['fraction','fractions','numerator','denominator','division','halves','thirds','whole','parts'],
  ['grammar','sentence','sentences','noun','verb','syntax','punctuation','language']
];
function semanticWords(value) {
  const words = new Set(String(value).toLowerCase().match(/[a-z0-9]+/g) || []);
  for (const word of [...words]) {
    if (word.endsWith('ies') && word.length > 4) words.add(word.slice(0, -3) + 'y');
    else if (word.endsWith('s') && word.length > 3) words.add(word.slice(0, -1));
    if (word.endsWith('ing') && word.length > 5) words.add(word.slice(0, -3));
    if (word.endsWith('ed') && word.length > 4) words.add(word.slice(0, -2));
  }
  for (const group of relatedTerms) if (group.some(word => words.has(word))) group.forEach(word => words.add(word));
  return new Set([...words].filter(word => !stopWords.has(word)));
}
function hasOverlap(a, b) {
  const left = semanticWords(a), right = semanticWords(b);
  return [...left].some(word => right.has(word));
}
function relationshipChecks(data) {
  const links = [];
  const roleMap = [
    {role:/\b(tutor|teacher|educator|instructor|coach)\b/i, task:/\b(explain|teach|tutor|guide|quiz|instruct|clarify)\b/i, label:'teaching'},
    {role:/\b(writer|author|editor|copywriter)\b/i, task:/\b(write|draft|edit|compose|rewrite|proofread)\b/i, label:'writing'},
    {role:/\b(analyst|researcher|scientist|investigator)\b/i, task:/\b(analy[sz]e|research|investigate|compare|evaluate|interpret)\b/i, label:'analysis'},
    {role:/\b(developer|programmer|coder|engineer)\b/i, task:/\b(code|debug|program|implement|build|develop)\b/i, label:'development'},
    {role:/\b(translator|interpreter)\b/i, task:/\b(translate|interpret)\b/i, label:'translation'}
  ];
  const roleType = roleMap.find(item => item.role.test(data.role));
  const taskType = roleMap.find(item => item.task.test(data.task));
  if (roleType && taskType) {
    links.push({name:'ROLE ↔ TASK', ok:roleType === taskType, detail:roleType === taskType ? `Role and task both fit ${roleType.label}.` : `Role suggests ${roleType.label}, while the task suggests ${taskType.label}.`});
  } else if (hasOverlap(data.role, data.task)) {
    links.push({name:'ROLE ↔ TASK', ok:true, detail:'Role and task share relevant terms.'});
  } else {
    links.push({name:'ROLE ↔ TASK', ok:null, detail:'Check that the role is suitable for the requested task.'});
  }

  const learnerContext = /\b(learner|student|child|audience|beginner|knows|understands|experience|background)\b/i.test(data.input);
  const teachingTask = /\b(explain|teach|tutor|instruct|lesson)\b/i.test(data.task);
  const inputLinked = hasOverlap(data.task, data.input) || (learnerContext && teachingTask);
  links.push({name:'TASK ↔ INPUT', ok:inputLinked, detail:inputLinked ? 'Input provides topic or audience context for the task.' : 'Input has no clear topic or audience link to the task; review that it supplies relevant context.'});

  const outputMatches = hasOverlap(data.task, data.output) ||
    (/\b(explain|teach|describe)\b/i.test(data.task) && /\b(explanation|example|question|summary|lesson)\b/i.test(data.output)) ||
    (/\b(summarize|summarise)\b/i.test(data.task) && /\b(summary|bullet|key points)\b/i.test(data.output)) ||
    (/\b(compare|analyze|analyse|evaluate)\b/i.test(data.task) && /\b(comparison|analysis|table|findings)\b/i.test(data.output));
  links.push({name:'TASK ↔ OUTPUT', ok:outputMatches, detail:outputMatches ? 'Requested output appears consistent with the task.' : 'Output does not clearly reflect the task; review the requested response type.'});

  const generalConstraint = /\b(simple|plain|language|word|words|concise|brief|short|long|format|bullet|table|json|tone|jargon|cite|citation|source|example|examples|accurate|clear|step|steps)\b/i;
  const constraintList = data.constraints || [];
  const specificConstraints = constraintList.filter(item => !generalConstraint.test(item));
  const constraintsLinked = constraintList.length > 0 && (specificConstraints.length === 0 || specificConstraints.every(item => hasOverlap(data.task, item) || hasOverlap(data.output, item)));
  links.push({name:'TASK/OUTPUT ↔ CONSTRAINTS', ok:constraintsLinked, detail:constraintsLinked ? 'Constraints appear general-purpose or related to the task/output.' : 'At least one constraint has no clear link to the task or output; review it.'});
  return links;
}
function suggestSyntaxFix(text) {
  const changes = [];
  const lines = text.split(/\r?\n/);
  const quoteCount = value => {
    let count = 0, escaped = false;
    for (const char of value) {
      if (char === '"' && !escaped) count++;
      if (char === '\\' && !escaped) escaped = true;
      else escaped = false;
    }
    return count;
  };
  for (let index = 0; index < lines.length; index++) {
    let line = lines[index];
    const colonFix = line.match(/^(\s*)(ROLE|TASK|INPUT|OUTPUT|CONSTRAINTS)(?=\s+\S)/i);
    if (colonFix && !new RegExp('^\\s*' + colonFix[2] + '\\s*:').test(line)) {
      line = line.replace(/^(\s*)(ROLE|TASK|INPUT|OUTPUT|CONSTRAINTS)(?=\s+)/i, '$1$2:');
      changes.push(`Added a colon after ${colonFix[2].toUpperCase()}.`);
    }
    const field = line.match(/^\s*(ROLE|TASK|INPUT|OUTPUT|CONSTRAINTS)\s*:\s*(.*)$/i);
    if (field && field[2].trimStart().startsWith('"') && quoteCount(field[2]) % 2 === 1) {
      line = line.replace(/\s*$/, '"');
      changes.push(`Closed the unfinished quoted value in ${field[1].toUpperCase()}.`);
    }
    if (/^\s*CONSTRAINTS\s*:/i.test(line)) {
      const commaFixed = line.replace(/("(?:\\.|[^"\\])*")(\s+)("(?:\\.|[^"\\])*")/g, '$1, $3');
      if (commaFixed !== line) {
        line = commaFixed;
        changes.push('Added a missing comma between constraint items.');
      }
      const listPart = line.replace(/"(?:\\.|[^"\\])*"/g, '""');
      if ((listPart.match(/\[/g) || []).length > (listPart.match(/\]/g) || []).length) {
        line += ']';
        changes.push('Added a closing bracket to the constraints list.');
      }
    }
    lines[index] = line;
  }
  let fixed = lines.join('\n');
  const outsideStrings = fixed.replace(/"(?:\\.|[^"\\])*"/g, '""').replace(/\/\/[^\n]*/g, '');
  const opens = (outsideStrings.match(/\{/g) || []).length;
  const closes = (outsideStrings.match(/\}/g) || []).length;
  if (opens > closes) {
    fixed += `${fixed.endsWith('\n') || !fixed ? '' : '\n'}}`;
    changes.push('Added a closing brace for PROMPT.');
  }
  return { text: fixed, changes };
}
function validate() {
  const text=src.value, {tokens,errors}=tokenize(text), events=[]; let i=0,error=null,data=null;
  const peek=()=>tokens[i], step=(state,ok,message)=>events.push({state,ok,message});
  function take(kind,label) { if(peek().kind!==kind){const t=peek();error={pos:t.pos,message:`Expected ${label}; found ${t.kind==='EOF'?'end of input':`“${t.value}”`}.`};step(label,false,error.message);return null;}const t=tokens[i++];step(label,true,`Read ${label}`);return t; }
  function field(kind,label){if(!take(kind,label+':')||!take(':','colon after '+label))return null;return take('STRING','quoted string')?.value;}
  if(errors.length){error=errors[0];step('LEXER',false,error.message);}
  else {
    step('LEXER',true,`${tokens.length-1} tokens recognized`);
    if(take('PROMPT','PROMPT')&&take('{','opening brace')) {
      data={}; data.role=field('ROLE','ROLE'); if(!error)data.task=field('TASK','TASK');
      if(!error)data.input=field('INPUT','INPUT'); if(!error)data.output=field('OUTPUT','OUTPUT');
      if(!error&&take('CONSTRAINTS','CONSTRAINTS')&&take(':','colon')&&take('[','opening bracket')) {
        data.constraints=[];
        if(peek().kind!==']') { while(true) { const t=take('STRING','constraint string'); if(!t)break; data.constraints.push(t.value); if(peek().kind!==',')break; i++; step('comma',true,'List separator'); } }
        if(!error)take(']','closing bracket');
      }
      if(!error)take('}','closing brace');
      if(!error&&peek().kind!=='EOF'){error={pos:peek().pos,message:'Unexpected content after closing brace.'};step('EOF',false,error.message);}
      else if(!error)step('EOF',true,'Input fully consumed'); if(!error)data=data;
    }
  }
  if(error){const before=text.slice(0,error.pos),line=before.split('\n').length,column=before.length-before.lastIndexOf('\n'),repair=suggestSyntaxFix(text);status.className='badge bad';status.textContent='SYNTAX ERROR';result.className='pad';result.innerHTML=`<p><b>Line ${line}, column ${column}:</b> ${esc(error.message)}</p><p>Required order: PROMPT → ROLE → TASK → INPUT → OUTPUT → CONSTRAINTS.</p>${repair.changes.length?`<div class="repair-box"><b>Possible safe fixes</b><ul>${repair.changes.map(change=>`<li>${esc(change)}</li>`).join('')}</ul><button type="button" class="repair-button" id="applySyntaxFix">Apply fixes and revalidate</button></div>`:'<p class="meta">No automatic fix is available for this error. Correct the prompt content or field order, then validate again.</p>'}`;if(repair.changes.length)document.querySelector('#applySyntaxFix').addEventListener('click',()=>{src.value=repair.text;validate();result.insertAdjacentHTML('afterbegin','<p class="repair-success">Applied the listed syntax fixes. Review the prompt before using it.</p>');});tree.textContent='Derivation stopped at the first error. No complete parse tree.';renderTrace(events);return;}
  const issues=[],warnings=[];
  for(const [key,label] of [['role','ROLE'],['task','TASK'],['input','INPUT'],['output','OUTPUT']])if(!data[key].trim())issues.push(`${label} should not be empty.`);
  
  if(!/\b(explain|summari[sz]e|write|generate|classify|translate|compare|analy[sz]e|create|list|answer|convert|debug|review|extract|describe|teach|draft|plan)\b/i.test(data.task))warnings.push('Make TASK more actionable with a clear verb, such as explain or compare.');
  if(!/\b(format|table|bullet|JSON|paragraph|question|word|sentence|list|code|schema|section|length|under)\b/i.test(data.output))warnings.push('Specify an output format, length, or structure.');
  if(data.constraints.length>8)warnings.push('Consider prioritizing constraints; many can compete.');
  const links = relationshipChecks(data);
  const reviewCount = links.filter(link => link.ok !== true).length;
  status.className='badge '+(issues.length?'bad':'ok');status.textContent=issues.length?'INVALID':'VALID';
  const checks=[['ok','Lexical analysis passed: source characters form recognized tokens.'],['ok','Grammar accepted: fields appear once and in required order.'],...issues.map(x=>['error',x]),...warnings.map(x=>['warn',x])];
  result.className='pad';result.innerHTML=`<p><b>${issues.length?'Grammar passed; required content needs attention.':'Prompt format is valid.'}</b></p><div class="checks">${checks.map(([kind,msg])=>`<div class="check ${kind}">${kind==='ok'?'✓':kind==='warn'?'△':'×'} &nbsp;${esc(msg)}</div>`).join('')}</div><h4 class="relation-heading">Field relationship check · ${links.length-reviewCount}/${links.length} linked</h4><div class="checks relation-checks">${links.map(link=>`<div class="check ${link.ok===true?'ok':'warn'}"><span class="relation-state">${link.ok===true?'✓ LINKED':'△ REVIEW'}</span><b>${esc(link.name)}</b> — ${esc(link.detail)}</div>`).join('')}</div><p class="meta">${tokens.length-1} TOKENS · ${data.constraints.length} CONSTRAINTS · Relationship checks are heuristic suggestions.</p>`;
  tree.innerHTML=`<b>prompt</b>\n├─ PROMPT\n├─ {\n├─ <b>role</b> → ${esc(data.role)}\n├─ <b>task</b> → ${esc(data.task)}\n├─ <b>input</b> → ${esc(data.input)}\n├─ <b>output</b> → ${esc(data.output)}\n├─ <b>constraints</b>\n${data.constraints.map((x,n)=>`│  ├─ [${n+1}] ${esc(x)}`).join('\n')}\n└─ }`;renderTrace(events);
}
function renderTrace(events){trace.innerHTML=events.map((x,n)=>`q${n} <b>→ ${esc(x.state)}</b> &nbsp; ${x.ok?'✓':'×'} ${esc(x.message)}`).join('\n');}
document.querySelector('#run').onclick=validate;
document.querySelector('#sample').onclick=()=>{src.value=example;validate();};
document.querySelector('#clear').onclick=()=>{src.value='';status.className='badge';status.textContent='WAITING';result.className='pad empty';result.textContent='Run the validator to see lexical, syntax, and semantic analysis.';tree.className='tree empty';tree.textContent='Parse tree appears after validation.';trace.className='trace empty';trace.textContent='Transitions appear after validation.';src.focus();};
src.addEventListener('keydown',event=>{if((event.ctrlKey||event.metaKey)&&event.key==='Enter')validate();});

// Convert a natural-language prompt into the formal syntax without inventing missing fields.
(function addPromptBuilder() {
  if (!src || document.querySelector('#promptBuilder')) return;

  const wrapper = document.createElement('div');
  wrapper.className = 'prompt-workspace';
  src.parentNode.insertBefore(wrapper, src);
  wrapper.appendChild(src);

  const panel = document.createElement('section');
  panel.id = 'promptBuilder';
  panel.className = 'builder-panel';
  panel.innerHTML = `
    <h3>Simple prompt</h3>
    <p>Enter your request in everyday language. We will preserve it and place it in the prompt format.</p>
    <textarea id="simplePrompt" placeholder="Example: Explain photosynthesis to a 12-year-old in simple language."></textarea>
    <button type="button" id="convertPrompt">Convert and validate</button>
    <p class="builder-note">The converter looks for common cues such as “as a tutor,” “I know,” “in a table,” and “under 100 words.” Any section it cannot identify stays empty for validation.</p>
  `;
  wrapper.appendChild(panel);

  const style = document.createElement('style');
  style.textContent = `
    .prompt-workspace{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(260px,.9fr);gap:16px;align-items:start}
    .prompt-workspace>#src{min-width:0;width:100%;box-sizing:border-box}
    .builder-panel{padding:15px;border:1px solid #2b352f;border-radius:12px;background:#141a16;color:#edf3ee;font:12px var(--sans,Arial,sans-serif)}
    .builder-panel h3{margin:0 0 7px;font:600 15px var(--head,Arial,sans-serif)}
    .builder-panel p{font-size:11px;line-height:1.5;color:#9aa79e}
    .builder-panel label{display:block;margin:10px 0 4px;color:#b5f36a;font:10px var(--mono,monospace)}
    .builder-panel textarea{display:block;width:100%;min-height:150px;margin-top:10px;padding:10px;box-sizing:border-box;border:1px solid #354039;border-radius:7px;background:#101411;color:#edf3ee;font:11px/1.6 var(--sans,Arial,sans-serif);resize:vertical}
    .builder-panel button{width:100%;margin-top:12px;padding:10px;border:0;border-radius:8px;background:#b5f36a;color:#16200f;font-weight:700;cursor:pointer}
    .builder-panel .builder-note{margin-bottom:0}
    @media(max-width:850px){.prompt-workspace{grid-template-columns:1fr}}
  `;
  document.head.appendChild(style);

  document.querySelector('#convertPrompt').addEventListener('click', () => {
    const original = document.querySelector('#simplePrompt').value.trim();
    if (!original) {
      alert('Enter a prompt first.');
      return;
    }

    const fields = { ROLE:'', TASK:'', INPUT:'', OUTPUT:'', CONSTRAINTS:[] };
    const marks = [...original.matchAll(/\b(ROLE|TASK|INPUT|OUTPUT|CONSTRAINTS)\s*:\s*/gi)];

    if (marks.length) {
      for (let index = 0; index < marks.length; index++) {
        const mark = marks[index];
        const start = mark.index + mark[0].length;
        const end = index + 1 < marks.length ? marks[index + 1].index : original.length;
        let value = original.slice(start, end).trim().replace(/[;,\s]+$/, '');
        const key = mark[1].toUpperCase();
        if (key === 'CONSTRAINTS') {
          const quoted = [...value.matchAll(/"((?:\\.|[^"\\])*)"/g)].map(item => {
            try { return JSON.parse('"' + item[1] + '"'); } catch { return item[1]; }
          });
          fields.CONSTRAINTS = quoted.length ? quoted : value.replace(/^\[|\]$/g, '').split(/[;,\n]/).map(item => item.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
        } else {
          value = value.replace(/^"([\s\S]*)"$/, '$1').replace(/^'([\s\S]*)'$/, '$1');
          fields[key] = value;
        }
      }
    } else {
      // Extract common natural-language cues. This is a small rule-based
      // converter, so ambiguous or missing sections are left empty.
      let task = original;
      const sentenceEnd = /[.!?](?:\s|$)/;

      // ROLE cues: "as a tutor", "act as a teacher", "you are a writer".
      const roleMatch = original.match(/\b(?:as\s+(?:you\s+are\s+)?|act as\s+|you are\s+)(?:a|an|the)?\s*([\w-]+(?:\s+[\w-]+){0,3}?)(?=\s+(?:and|who|that|,|to me|I know|I have|I am|with|for|in|under|using)\b|[,.!?]|$)/i);
      if (roleMatch) {
        fields.ROLE = `You are a ${roleMatch[1].trim()}`;
        task = task.replace(roleMatch[0], ' ');
      }

      // INPUT cues: audience age, prior knowledge, and supplied context.
      // Collect more than one cue so audience and background both survive.
      const inputFacts = [];
      const inputPatterns = [
        { pattern: /\b(?:to|for)\s+(?:a|an)?\s*(\d{1,2})[- ]year[- ]old(?:\s+(boy|girl|student|learner|child))?/i, format: match => `Audience: ${match[1]}-year-old${match[2] ? ` ${match[2]}` : ''}` },
        { pattern: /\bI\s+(?:already\s+)?know\s+([^.!?]+?)(?=\s+(?:as|and|but|in|under|using)\b|[.!?]|$)/i, format: match => `User knows ${match[1].trim()}` },
        { pattern: /\b(?:he|she|they|the learner|the student|the audience)\s+(?:already\s+)?knows?\s+([^.!?]+?)(?=\s+(?:as|and|but|in|under|using)\b|[.!?]|$)/i, format: match => `Learner knows ${match[1].trim()}` },
        { pattern: /\bI\s+have\s+(?:some\s+)?(?:knowledge|experience|background)\s+(?:of|in|with)\s+([^.!?]+?)(?=\s+(?:as|and|but|in|under|using)\b|[.!?]|$)/i, format: match => `User has prior knowledge of ${match[1].trim()}` }
      ];
      for (const item of inputPatterns) {
        const inputMatch = original.match(item.pattern);
        if (inputMatch) {
          inputFacts.push(item.format(inputMatch));
          task = task.replace(inputMatch[0], ' ');
        }
      }
      fields.INPUT = inputFacts.join('; ');

      // OUTPUT cues: requested answer shape or length.
      const outputMatch = task.match(/\b(?:in|as)\s+(?:the form of\s+)?(bullet points?|a table|JSON|a list|steps?|\d+ paragraphs?|\d+ sentences?)\b/i);
      if (outputMatch) {
        fields.OUTPUT = `A response in ${outputMatch[1].trim()}`;
        task = task.replace(outputMatch[0], ' ');
      }

      const lengthMatch = task.match(/\b(?:under|within|at most|no more than)\s+(\d+)\s+words?\b/i);
      if (lengthMatch) {
        fields.CONSTRAINTS.push(`Keep it under ${lengthMatch[1]} words`);
        task = task.replace(lengthMatch[0], ' ');
      }

      // Constraint cues: explicit style, tone, or inclusion instructions.
      const constraintPatterns = [
        /\b(in simple language|in simple terms|simply|briefly|concisely|step by step|without jargon|with examples)\b/ig,
        /\b(include|avoid|use|explain with)\s+([^.!?,]+?)(?=\s+(?:as|and|but|I know|I have)\b|[.!?]|$)/ig
      ];
      for (const pattern of constraintPatterns) {
        for (const match of [...task.matchAll(pattern)]) {
          const constraint = match[0].trim();
          if (!fields.CONSTRAINTS.some(item => item.toLowerCase() === constraint.toLowerCase())) {
            fields.CONSTRAINTS.push(constraint.charAt(0).toUpperCase() + constraint.slice(1));
          }
          task = task.replace(match[0], ' ');
        }
      }

      // Remove conversational fillers while retaining the requested action/topic.
      task = task
        .replace(/\b(to me|please|for me)\b/ig, ' ')
        .replace(/\s+/g, ' ')
        .replace(/^[\s,.;and]+|[\s,.;]+$/ig, '')
        .trim();

      fields.TASK = task || original;

      // A clear action verb implies a basic response type. This fills OUTPUT
      // from the task's meaning; the user can still edit it in the main editor.
      if (!fields.OUTPUT) {
        if (/\b(explain|teach|describe)\b/i.test(fields.TASK)) {
          fields.OUTPUT = "A clear explanation of the requested topic";
        } else if (/\b(summarize|summarise)\b/i.test(fields.TASK)) {
          fields.OUTPUT = "A concise summary of the requested topic";
        } else if (/\b(compare|contrast)\b/i.test(fields.TASK)) {
          fields.OUTPUT = "A comparison of the requested topics";
        } else if (/\b(list|name|identify)\b/i.test(fields.TASK)) {
          fields.OUTPUT = "An organized list of the requested items";
        } else if (/\b(write|draft|compose)\b/i.test(fields.TASK)) {
          fields.OUTPUT = "A written response for the requested topic";
        }
      }
    }

    src.value = `PROMPT {\n` +
      `  ROLE: ${JSON.stringify(fields.ROLE)}\n` +
      `  TASK: ${JSON.stringify(fields.TASK)}\n` +
      `  INPUT: ${JSON.stringify(fields.INPUT)}\n` +
      `  OUTPUT: ${JSON.stringify(fields.OUTPUT)}\n` +
      `  CONSTRAINTS: [${fields.CONSTRAINTS.map(item => JSON.stringify(item)).join(', ')}]\n` +
      `}`;
    validate();
  });
})();

