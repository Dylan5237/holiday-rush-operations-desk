# Install the Holiday Rush SCO components with IPM

The `holiday-rush-sco` package contains the IRIS REST application classes, Embedded Python rules, supplier and humidity analytics, weather Production service, and synthetic humidity replay. Use the pinned SCO Community Edition `2026.1-1.7.3` and its `SC` namespace. The official CrunchCo CSVs are provided separately by the pinned contest setup repository. The browser workbench is served from the source repository.

## Choose one 0.6.0 installation

The [source quick start](../README.md#run-locally-with-sco) needs no IPM. For an exact IPM install, use the [0.6.0 archive](https://github.com/Dylan5237/holiday-rush-operations-desk/releases/download/v0.6.0/holiday-rush-sco-0.6.0.tgz) in a fresh SCO instance. You can also load the source or use the [community registry](https://pm.community.intersystems.com/packages/holiday-rush-sco) once it serves the matching release. Use only one method per instance.

IPM installs the joint engine and standard `HolidayRush` package. The optional exercise files are included but the handover classes, template, service account and application stay unregistered. Initialize the ordinary API first. The [isolated handover guide](handover.md#archive-only-backend) covers activation and verification without a source mount.

### Enable IPM in the SC namespace

In the IRIS terminal, use `zpm "version"` to check whether IPM is available. If the instance has no IPM installation, load the installer included with IRIS:

```objectscript
zn "%SYS"
do $system.OBJ.Load($system.Util.InstallDirectory()_"dist/install/misc/zpm.xml","ck")
```

On the pinned image, the bootstrap can finish with `Cannot downgrade zpm from version 0.10.7 to 0.10.5`. Check `zpm "version"` in `%SYS`. If 0.10.7 is present, keep that version. Stop and investigate any other installation error.

**Explicitly map IPM into SC on this fresh instance**, even if `zpm "version"` already lists SC. The version listing alone does not prove the module document handler is registered. Skipping the mapping can cause `User defined document 'holiday-rush-sco.ZPM' not supported`.

```objectscript
zn "%SYS"
zpm "enable -map -ns SC"
zn "SC"
zpm "version"
```

### Install from the public registry

In `SC` run `zpm "repo -list"`. If there is no community repository, add it once in that namespace.

```objectscript
zpm "repo -r -n community -url https://pm.community.intersystems.com/"
```

Install the published package, then confirm the version before continuing to [initialization](#initialize-the-instance).

```objectscript
zpm "install holiday-rush-sco"
zpm "list holiday-rush-sco"
```

If the result differs from `holiday-rush-sco 0.6.0`, stop and use the release archive on a fresh instance. Registry approval and GitHub release dates can differ.

### Load the source or archive locally

Use one of the following commands on a fresh instance. The path must be visible inside SCO. A source directory must contain `module.xml`.

```objectscript
zpm "load /path/to/holiday-rush-source"
zpm "list holiday-rush-sco"
```

```objectscript
zpm "load /path/to/holiday-rush-sco-0.6.0.tgz"
zpm "list holiday-rush-sco"
```

For either local input, confirm that the list command reports `holiday-rush-sco 0.6.0`.

## Initialize the instance

In `SC`, start the SCO Production and initialize the contest instance using the official dataset at the indicated server path. The import checks the exact snapshot and refuses to replace unrelated data.

```objectscript
write ##class(HolidayRush.Install).ImportData("/opt/crunchco-dataset")
do $system.Status.DisplayError(##class(HolidayRush.Install).SetupAnalytics())
do $system.Status.DisplayError(##class(HolidayRush.Install).RegisterApi())
do $system.Status.DisplayError(##class(HolidayRush.WeatherService).Configure())
do $system.Status.DisplayError(##class(HolidayRush.WeatherService).SeedReplay())
```

The import reports 30,938 rows with no mismatches. Use the matching release verifier. With the local SCO web gateway exposed on port `58173`, verify the REST application, demo issue, and Production error totals:

```shell
python -m scripts.verify http://127.0.0.1:58173 --source sco --require-issue
```

The verification should print PASS lines. Start the UI from the **matching source version** in a separate terminal.

```shell
python serve.py --sco-url http://127.0.0.1:58173
```

Open [the workbench](http://127.0.0.1:58174/). Start in Warehouse Overview, then choose **Open joint plan**. The [validation report](final-validation.md) lists checks for the source and archive paths.

## Build the archive

Build in a **separate, clean** SCO instance with IPM mapped to SC. Load the 0.6.0 source root and package it before initialization. `RegisterApi()` creates a weather event SQL view at runtime. Packaging an initialized instance can include a generated class for this view. Write the archive to a directory writable by IRIS.

```objectscript
zn "SC"
zpm "load /path/to/holiday-rush-source"
zpm "list holiday-rush-sco"
zpm "package -p /writable/path/holiday-rush-sco-0.6.0/ holiday-rush-sco"
```

The generated file is `/writable/path/holiday-rush-sco-0.6.0.tgz`. The [release](https://github.com/Dylan5237/holiday-rush-operations-desk/releases/tag/v0.6.0) includes the archive and its SHA-256 checksum. Open Exchange publishes packages to the community IPM registry after release approval. See the [official IPM publishing guide](https://docs.openexchange.intersystems.com/apps/ipm/).
