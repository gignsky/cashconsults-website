{
  description = "CASH Consults — Astro, fully static";

  inputs = {
    # Same pin as kottonmouth and christina-website: gigpkgs carries roll-flow.
    nixpkgs.url = "github:gignsky/gigpkgs/gigpkgs-unstable";
    flake-utils.url = "github:numtide/flake-utils";
  };

  outputs = { self, nixpkgs, flake-utils }:
    flake-utils.lib.eachDefaultSystem (system:
      let
        pkgs = nixpkgs.legacyPackages.${system};
        inherit (pkgs) lib;

        # The whole deployable site: the Astro static build (dist/), plus a
        # `tidy` lint pass over every page. $out is the built tree, ready to be
        # handed to Workers static assets verbatim.
        cashconsults-site = pkgs.buildNpmPackage {
          pname = "cashconsults-site";
          version = (builtins.fromJSON (builtins.readFile ./package.json)).version;

          # Only what the build reads, so edits to dns/, design/ or the docs
          # don't rebuild the site.
          src = lib.fileset.toSource {
            root = ./.;
            fileset = lib.fileset.unions [
              ./package.json
              ./package-lock.json
              ./astro.config.mjs
              ./tsconfig.json
              ./src
              ./public
            ];
          };

          # Refresh with `nix run nixpkgs#prefetch-npm-deps -- package-lock.json`
          # whenever package-lock.json changes.
          npmDepsHash = "sha256-xbKHA6u41Qe/zYdsT37t9KYq0u4C6TgnF9MEIDfJ4h0=";

          # Native postinstall scripts (wrangler's workerd, esbuild) are not
          # needed to build static pages.
          npmFlags = [ "--ignore-scripts" ];

          nativeBuildInputs = [ pkgs.html-tidy ];

          env.ASTRO_TELEMETRY_DISABLED = "1";

          buildPhase = ''
            runHook preBuild
            npm run build
            # Lint the markup, but never let a cosmetic warning fail the deploy.
            find dist -name '*.html' | sort | while read -r page; do
              echo "Checking $page markup..."
              tidy -q -e "$page" || echo "tidy reported warnings (non-fatal)"
            done
            runHook postBuild
          '';

          installPhase = ''
            runHook preInstall
            mkdir -p $out
            cp -r dist/. $out/
            runHook postInstall
          '';

          meta = {
            description = "CASH Consults site (Astro, static)";
            homepage = "https://cashconsults.com";
          };
        };
      in
      {
        packages.default = cashconsults-site;
        packages.site = cashconsults-site;
        checks.site = cashconsults-site;

        # `nix run` spins up a throwaway local preview of the built site.
        apps.default = {
          type = "app";
          program = "${pkgs.writeShellScript "serve-cashconsults" ''
            exec ${pkgs.python3}/bin/python3 -m http.server 8080 \
              --directory ${cashconsults-site}
          ''}";
        };

        devShells.default = pkgs.mkShell {
          packages = with pkgs; [
            nodejs_22
            python3
            git
            html-tidy
            # Branch workflow (roll/* -> rolling -> main); gates live in
            # .roll-flow.toml and expect node/npm from this shell.
            roll-flow
          ];
          shellHook = ''
            echo "  CASH Consults dev shell"
            echo "  npm install      -- install dependencies"
            echo "  npm run dev      -- dev server on http://localhost:4321"
            echo "  npm run build    -- static build into dist/"
            echo "  nix build .#site -- the Nix build (tidy-linted), at ./result"
            echo "  rf status        -- roll-flow: where this branch sits"
          '';
        };
      });
}
