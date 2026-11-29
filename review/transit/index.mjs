import {createFloatingWorld} from './scene.js';
import {createTownLibrary,integrateTown} from './town-reconstruction.js';
import {populationCatalog,populateTown} from '../../assets/js/floating-atlas/town-population.js?v=1';
import {guildCatalog,integrateGuild} from '../../assets/js/floating-atlas/guild-integration.js?v=c2-5';
import {skyportCatalog,integrateSkyport} from '../../assets/js/floating-atlas/skyport-integration.js?v=c3-final';
import {polishCatalog,decorateSkyport} from '../../assets/js/floating-atlas/skyport-polish.js?v=1';
import {wildlifeCatalog,populateWildlife} from '../../assets/js/floating-atlas/wildlife.js';
import {habitatCatalog,populateHabitat} from '../../assets/js/floating-atlas/habitat.js';
import * as exploration from '../../assets/js/floating-atlas/wilderness.js';
import {terrainSample,safeGround} from '../../assets/js/floating-atlas/terrain.js?v=73';
import {surface,normalizeSolids} from '../terrain.mjs';

export async function loadTransit() {
  const library=createTownLibrary({...populationCatalog,...guildCatalog,...skyportCatalog,...polishCatalog,...wildlifeCatalog,...habitatCatalog});
  const world=await createFloatingWorld({library});
  const town=await integrateTown(world);
  const props=await populateTown(world,town);
  const guild=await integrateGuild(world,town);
  const skyport=await integrateSkyport(world,town);
  const polish=await decorateSkyport(world,town,skyport);
  const wilderness=exploration.createWilderness(world,town.heightAt);
  const animals=await populateWildlife(world,town);
  const habitat=await populateHabitat(world,town,animals);
  const terrainHeight=(x,z)=>terrainSample(x,z).fraction<=1 ? town.shelf.heightAt(x,z) : null;
  const allow=(x,z)=>safeGround(x,z) ? 1 : 0;
  const civicHeight=(x,z)=>{
    const y=town.civicSupport(x,z);
    return y>-100 ? y : null;
  };
  const interiorHeight=(x,z)=>{
    const y=town.floorSupport(x,z);
    return y>-100 ? y : null;
  };
  const cliffs=world.scene.getObjectByName('Chiseled geological strata / closed underside');
  let previous, solids;
  const detail={
    surfaces:[surface('terrain',terrainHeight,allow,{underside:-85}),
      surface('civic-paving',civicHeight,allow,{underside:y=>y-.18}),
      surface('building-floors',interiorHeight,allow,{underside:y=>y-.24,landing:false})],
    solids() {
      if(previous!==world.obstacles || solids?.length!==world.obstacles.length){
        previous=world.obstacles;
        solids=normalizeSolids(previous,town.heightAt);
      }
      return solids;
    },cliffs:[cliffs],
  };
  return {world,town,guild,detail,skyport,exploration,
    update(t,dt,reduced,camera,point) {world.update(t,reduced,camera); animals.update(dt,camera,reduced,point);},
    dispose(){habitat.dispose();animals.dispose();wilderness.dispose();polish.dispose();skyport.dispose();guild.dispose();props.dispose();town.dispose();world.dispose();},
  };
}
