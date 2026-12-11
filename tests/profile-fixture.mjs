import {readFileSync} from "node:fs";
export function migrateAll(sql){
 for(const file of ["0000_initial","0001_replays","0002_solo_sessions","0003_solo_session_history","0004_round_chat","0005_postgame_chat","0006_profiles","0007_review_likes","0008_review_note_inbox","0009_review_comments"])sql.exec(readFileSync(new URL("../drizzle/"+file+".sql",import.meta.url),"utf8"));
}
export function seedLegacy(sql,user="test-user"){
 sql.prepare("INSERT INTO family_settings(user_id,human_name,legacy) VALUES (?,'西西',1)").run(user);
 sql.prepare("INSERT INTO agent_profiles(user_id,id,name,created_at) VALUES (?,'default','远远','2026-12-11')").run(user);
}
export function sqliteDB(sql){
 return {prepare(query){return {query,args:[],bind(...args){this.args=args;return this;},async first(){return sql.prepare(query).get(...this.args)??null;},async all(){return {results:sql.prepare(query).all(...this.args)}},async run(){return {meta:{changes:Number(sql.prepare(query).run(...this.args).changes)}}}}},async batch(statements){const result=[];sql.exec("BEGIN");try{for(const s of statements){if(/^\s*(SELECT|WITH)\b/i.test(s.query))result.push(await s.all());else result.push(await s.run())}sql.exec("COMMIT");return result}catch(error){sql.exec("ROLLBACK");throw error}}};
}
// Existing narrow mocks test trading behavior, not profile SQL. Give them a
// fixed, already-migrated legacy family; real isolation is tested with SQLite.
export function withLegacyProfile(db){
 return {...db,prepare(query){
   if(query.includes("SELECT human_name, legacy FROM family_settings"))return {bind(){return this},async first(){return {human_name:"西西",legacy:1}}};
   if(query.includes("SELECT id,name FROM agent_profiles"))return {bind(){return this},async all(){return {results:[{id:"default",name:"远远"}]}}};
   if(/^SELECT .* FROM (review_likes|review_note_inbox|review_comments)/i.test(query))return {bind(){return this},async first(){return null},async all(){return {results:[]}}};
   return db.prepare(query);
 }};
}
