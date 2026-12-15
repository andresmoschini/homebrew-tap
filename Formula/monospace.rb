class Monospace < Formula
  desc "Interactive terminal editor for ASCII and Unicode box-drawing diagrams"
  homepage "https://andresmoschini.github.io/monospace/"
  # No `version`: Homebrew reads it from the url, and `brew audit --strict` refuses a version line
  # that repeats what it can scan. The release tag is the one place the version is written.
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/andresmoschini/monospace/releases/download/v0.1.10/monospace-v0.1.10-aarch64-apple-darwin.tar.gz"
      sha256 "e75ab3c6445921516e4139c829fa4a073777dcf40a1417b9696d0a67dce41868"
    end

    on_intel do
      url "https://github.com/andresmoschini/monospace/releases/download/v0.1.10/monospace-v0.1.10-x86_64-apple-darwin.tar.gz"
      sha256 "06a0243eb80da9f7d665aad643d7d15682da1c9cb57f791c0f7345c35483fdf2"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/andresmoschini/monospace/releases/download/v0.1.10/monospace-v0.1.10-aarch64-unknown-linux-gnu.tar.gz"
      sha256 "68bca8346d5d4fbb7b69742350bed7b2d5dff54e6c8f4c9d71b7a4c82cb02f68"
    end

    on_intel do
      url "https://github.com/andresmoschini/monospace/releases/download/v0.1.10/monospace-v0.1.10-x86_64-unknown-linux-gnu.tar.gz"
      sha256 "e620301d9697bc02bc3eb28545a1db666207e4cf3d3388459dd52ca4a83d4610"
    end
  end

  # The archive holds a single `monospace-v<version>-<target>/` directory, which Homebrew unwraps,
  # so the binary sits at the archive root by the time this runs.
  def install
    bin.install "monospace"
  end

  test do
    # The binary takes `usage: monospace [path]` and has no `--version` flag: its version is only
    # drawn in the running interface. An extra argument is rejected before the terminal is taken,
    # which makes this a non-interactive check of the argument parsing and the usage text.
    assert_match "usage: monospace [path]",
                 shell_output("#{bin}/monospace first-argument second-argument 2>&1", 1)
  end
end
