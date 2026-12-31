import { readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { withDangerousMod, withXcodeProject, type ConfigPlugin, type XcodeProject } from 'expo/config-plugins';

// Puts the watch app into the iPhone app (MOMO-US-609). The generated project refers to apps/watch/MomoWatch.xcodeproj,
// builds the watch app first and copies it into Momo.app/Watch, where iOS finds it. Nothing of the watch app is written
// down twice: only what both have to agree on goes along, in a file the watch project reads.
const watchProject = (projectRoot: string) => join(projectRoot, '../watch/MomoWatch.xcodeproj');
const name = 'MomoWatch';

export const withWatch: ConfigPlugin = config => {
  config = withXcodeProject(config, change => {
    const { platformProjectRoot, projectRoot } = change.modRequest;
    const project = watchProject(projectRoot);
    embedWatch(
      change.modResults,
      relative(platformProjectRoot, project),
      readFileSync(join(project, 'project.pbxproj'), 'utf8')
    );
    return change;
  });
  return withDangerousMod(config, [
    'ios',
    change => {
      writeFileSync(join(change.modRequest.platformProjectRoot, 'Watch.xcconfig'), watchSettings(change));
      return change;
    }
  ]);
};

// Apple refuses an iPhone app whose watch app has another version or build number. The team is there only when it is
// given, because Xcode would otherwise write it into the watch project, which is in the repository.
export function watchSettings({ version, ios, extra }: Parameters<ConfigPlugin>[0]) {
  const settings = {
    MOMO_APP_ID: ios?.bundleIdentifier,
    MOMO_APP_SERVER: extra?.server as string,
    // Only a build to hand out must have a public server.
    MOMO_APP_RELEASE: extra?.release ? '1' : '0',
    MARKETING_VERSION: version,
    CURRENT_PROJECT_VERSION: ios?.buildNumber,
    DEVELOPMENT_TEAM: ios?.appleTeamId
  };
  return Object.entries(settings)
    .filter(([, value]) => value)
    .map(([key, value]) => `${key} = ${value!.replaceAll('//', '/$()/')}\n`)
    .join('');
}

// `path` leads from the phone's project to the watch's, whose content is `watch`.
export function embedWatch(project: XcodeProject, path: string, watch: string) {
  const { objects } = project.hash.project;
  if (JSON.stringify(objects.PBXFileReference).includes(path)) return;
  const id = (pattern: RegExp) => {
    const found = pattern.exec(watch)?.[1];
    if (!found) throw new Error(`${path} 里没有找到 ${name}`);
    return found;
  };
  const target = id(new RegExp(`(\\w{24}) /\\* ${name} \\*/ = \\{\\s*isa = PBXNativeTarget`));
  const product = id(new RegExp(`productReference = (\\w{24}) /\\* ${name}\\.app \\*/`));

  const add = (isa: string, comment: string, values: object) => {
    const value = project.generateUuid();
    (objects[isa] ??= {})[value] = { isa, ...values };
    objects[isa][`${value}_comment`] = comment;
    return { value, comment };
  };
  const file = `${name}.xcodeproj`;
  const reference = add('PBXFileReference', file, {
    lastKnownFileType: '"wrapper.pb-project"',
    name: file,
    path: `"${path}"`,
    sourceTree: '"<group>"'
  }).value;
  // What the two projects know of each other: the target to build first, and the app that comes out of it.
  const portal = (proxyType: number, remoteGlobalIDString: string) =>
    add('PBXContainerItemProxy', 'PBXContainerItemProxy', {
      containerPortal: reference,
      proxyType,
      remoteGlobalIDString,
      remoteInfo: name
    }).value;
  const app = add('PBXReferenceProxy', `${name}.app`, {
    fileType: 'wrapper.application',
    path: `${name}.app`,
    remoteRef: portal(2, product),
    sourceTree: 'BUILT_PRODUCTS_DIR'
  });
  const products = add('PBXGroup', 'Products', { children: [app], name: 'Products', sourceTree: '"<group>"' }).value;

  const { firstProject } = project.getFirstProject();
  (firstProject.projectReferences ??= []).push({ ProductGroup: products, ProjectRef: reference });
  objects.PBXGroup[firstProject.mainGroup].children.push({ value: reference, comment: file });

  const { firstTarget: phone } = project.getFirstTarget();
  phone.dependencies.push(add('PBXTargetDependency', 'PBXTargetDependency', { name, targetProxy: portal(1, target) }));
  const phase = 'Embed Watch Content';
  const embed = add('PBXCopyFilesBuildPhase', phase, {
    buildActionMask: 2147483647,
    dstPath: '"$(CONTENTS_FOLDER_PATH)/Watch"',
    dstSubfolderSpec: 16,
    files: [
      add('PBXBuildFile', `${name}.app in ${phase}`, {
        fileRef: app.value,
        settings: { ATTRIBUTES: ['RemoveHeadersOnCopy'] }
      })
    ],
    name: `"${phase}"`,
    runOnlyForDeploymentPostprocessing: 0
  });
  // Before the scripts of React Native and CocoaPods. They read and write the finished app, and Xcode takes a copy that
  // comes after them for a circle.
  const resources = phone.buildPhases.findIndex(({ comment }: { comment: string }) => comment === 'Resources');
  phone.buildPhases.splice(resources + 1, 0, embed);
}
